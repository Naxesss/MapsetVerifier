using System.Globalization;
using MapsetVerifier.Parser.Difficulty;
using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.HitObjects;
using MapsetVerifier.Parser.Objects.HitObjects.Catch;
using MapsetVerifier.Parser.Objects.HitObjects.Mania;
using MapsetVerifier.Parser.Objects.HitObjects.Taiko;
using MapsetVerifier.Parser.Objects.TimingLines;
using MapsetVerifier.Parser.Statics;
using MapsetVerifier.Server.Model.BeatmapAnalysis;
using MathNet.Numerics;
using osu.Game.Rulesets.Difficulty.Skills;
using Serilog;

namespace MapsetVerifier.Server.Service;

public static class BeatmapAnalysisService
{
    private const double TimelineMarginMs = 2000;

    // osu!'s own strain section length, so the default grid is 1:1 with the underlying strain data
    // rather than averaging several sections into one point.
    private const int MsPerPeak = 400;
    private const int MaxSamplePoints = 1500; // Widen the grid on long maps instead of sending thousands of chart points.

    public static BeatmapAnalysisResult Analyze(string beatmapSetFolder)
    {
        try
        {
            var beatmapSet = new BeatmapSet(beatmapSetFolder);

            if (beatmapSet.InOverviewOrder().Count == 0)
                return BeatmapAnalysisResult.CreateError("No beatmaps found in folder.");

            var statistics = GetStatistics(beatmapSet);
            var generalSettings = GetGeneralSettings(beatmapSet);
            var difficultySettings = GetDifficultySettings(beatmapSet);

            return BeatmapAnalysisResult.CreateSuccess(
                statistics,
                generalSettings,
                difficultySettings
            );
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Failed to analyze beatmap for {Folder}", beatmapSetFolder);
            return BeatmapAnalysisResult.CreateError($"Analysis failed: {ex.Message}");
        }
    }

    public static ObjectsOverviewResult AnalyzeObjects(string beatmapSetFolder)
    {
        try
        {
            var beatmapSet = new BeatmapSet(beatmapSetFolder);

            if (beatmapSet.InOverviewOrder().Count == 0)
                return ObjectsOverviewResult.CreateError("No beatmaps found in folder.");

            var startTimeMs = GetTimelineStartTime(beatmapSet);
            var endTimeMs = GetTimelineEndTime(beatmapSet);
            var difficulties = beatmapSet
                .InOverviewOrder()
                .Select(beatmap => GetObjectsOverviewDifficulty(beatmap, endTimeMs))
                .ToList();

            return ObjectsOverviewResult.CreateSuccess(startTimeMs, endTimeMs, difficulties);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Failed to analyze objects overview for {Folder}", beatmapSetFolder);
            return ObjectsOverviewResult.CreateError(
                $"Objects overview analysis failed: {ex.Message}"
            );
        }
    }

    public static DifficultyOverviewResult AnalyzeDifficulty(string beatmapSetFolder)
    {
        try
        {
            var beatmapSet = new BeatmapSet(beatmapSetFolder);

            if (beatmapSet.InOverviewOrder().Count == 0)
                return DifficultyOverviewResult.CreateError("No beatmaps found in folder.");

            var msPerPeak = ResolveMsPerPeak(beatmapSet.InOverviewOrder());
            // Each diff runs one timed calc. Safe to parallelize across beatmaps, which may share names.
            var difficulties = beatmapSet
                .InOverviewOrder()
                .AsParallel()
                .AsOrdered()
                .Select(beatmap => GetDifficultyOverviewDifficulty(beatmap, msPerPeak))
                .ToList();

            return DifficultyOverviewResult.CreateSuccess(msPerPeak, difficulties);
        }
        catch (Exception ex) when (IsOperationCanceled(ex))
        {
            Log.Warning(ex, "Difficulty overview canceled for {Folder}", beatmapSetFolder);
            return DifficultyOverviewResult.CreateError(
                "Difficulty overview was canceled before it completed."
            );
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Failed to analyze difficulty overview for {Folder}", beatmapSetFolder);
            return DifficultyOverviewResult.CreateError(
                $"Difficulty overview analysis failed: {ex.Message}"
            );
        }
    }

    // Running in parallel wraps per-diff cancel exceptions in AggregateException.
    internal static bool IsOperationCanceled(Exception exception)
    {
        if (exception is OperationCanceledException)
            return true;

        if (exception is AggregateException aggregateException)
            return aggregateException
                .Flatten()
                .InnerExceptions.Any(inner => inner is OperationCanceledException);

        return exception.InnerException != null && IsOperationCanceled(exception.InnerException);
    }

    private static List<DifficultyStatistics> GetStatistics(BeatmapSet beatmapSet)
    {
        return beatmapSet
            .InOverviewOrder()
            .Select(beatmap =>
            {
                var mode = beatmap.GeneralSettings.mode;
                var isMania = mode == Beatmap.Mode.Mania;
                var keys = (int)beatmap.DifficultySettings.circleSize;

                var stats = new DifficultyStatistics
                {
                    Version = beatmap.MetadataSettings.version,
                    Mode = mode.ToString(),
                    StarRating = beatmap.StarRating,
                    CircleCount = beatmap.HitObjects.OfType<Circle>().Count(),
                    SliderCount = isMania ? null : beatmap.HitObjects.OfType<Slider>().Count(),
                    SpinnerCount = isMania ? null : beatmap.HitObjects.OfType<Spinner>().Count(),
                    HoldNoteCount = isMania ? beatmap.HitObjects.OfType<HoldNote>().Count() : null,
                    ColumnCount = isMania ? keys : 0,
                    NewComboCount = beatmap.HitObjects.Count(o =>
                        o.type.HasFlag(HitObject.Types.NewCombo)
                    ),
                    BreakCount = beatmap.Breaks.Count,
                    UninheritedLineCount = beatmap.TimingLines.OfType<UninheritedLine>().Count(),
                    InheritedLineCount = beatmap.TimingLines.OfType<InheritedLine>().Count(),
                    DrainTimeMs = beatmap.GetDrainTime(mode),
                    DrainTimeFormatted = Timestamp.Get(beatmap.GetDrainTime(mode)),
                    PlayTimeMs = beatmap.GetPlayTime(),
                    PlayTimeFormatted = Timestamp.Get(beatmap.GetPlayTime()),
                };

                // Mania column distribution
                if (isMania && keys > 0)
                {
                    stats.ObjectsPerColumn = Enumerable
                        .Range(0, keys)
                        .Select(col =>
                            beatmap.HitObjects.Count(o => ManiaExtensions.GetColumn(o, keys) == col)
                        )
                        .ToList();
                }

                // Kiai time calculation
                var kiaiMs = CalculateKiaiTime(beatmap);
                stats.KiaiTimeMs = kiaiMs;
                stats.KiaiTimeFormatted = Timestamp.Get(kiaiMs);

                return stats;
            })
            .ToList();
    }

    private static double CalculateKiaiTime(Beatmap beatmap)
    {
        var lines = beatmap.TimingLines.OrderBy(l => l.Offset).ToList();
        if (lines.Count == 0)
            return 0;

        double totalKiai = 0;
        double? kiaiStart = null;

        foreach (var line in lines)
        {
            if (line.Kiai && kiaiStart == null)
            {
                kiaiStart = line.Offset;
            }
            else if (!line.Kiai && kiaiStart != null)
            {
                totalKiai += line.Offset - kiaiStart.Value;
                kiaiStart = null;
            }
        }

        // If kiai extends to end of map
        if (kiaiStart != null && beatmap.HitObjects.Count > 0)
        {
            var lastObjectTime = beatmap.HitObjects.Max(o => o.GetEndTime());
            totalKiai += Math.Max(lastObjectTime - kiaiStart.Value, 0);
        }

        return totalKiai;
    }

    private static List<DifficultyGeneralSettings> GetGeneralSettings(BeatmapSet beatmapSet)
    {
        return beatmapSet
            .InOverviewOrder()
            .Select(beatmap =>
            {
                var mode = beatmap.GeneralSettings.mode;
                var hasStoryboard =
                    beatmap.HasDifficultySpecificStoryboard()
                    || (beatmapSet.Osb?.IsUsed() ?? false);
                var hasVideoOrStoryboard = beatmap.Videos.Any() || hasStoryboard;
                var countdownSetting = beatmap.GeneralSettings.countdown;
                var countdownSettingEnabled =
                    countdownSetting != Parser.Settings.GeneralSettings.Countdown.None;
                var hasCountdown = countdownSettingEnabled && beatmap.GetCountdownStartBeat() >= 0;

                return new DifficultyGeneralSettings
                {
                    Version = beatmap.MetadataSettings.version,
                    Mode = mode.ToString(),
                    AudioFileName = beatmap.GeneralSettings.audioFileName,
                    AudioLeadIn = beatmap.GeneralSettings.audioLeadIn,
                    StackLeniency =
                        mode == Beatmap.Mode.Standard
                            ? beatmap.GeneralSettings.stackLeniency.ToString(
                                CultureInfo.InvariantCulture
                            )
                            : null,
                    HasCountdown = hasCountdown,
                    CountdownInsufficientTime = countdownSettingEnabled && !hasCountdown,
                    CountdownSpeed = countdownSettingEnabled ? countdownSetting.ToString() : null,
                    CountdownOffset = countdownSettingEnabled
                        ? beatmap.GeneralSettings.countdownBeatOffset
                        : null,
                    LetterboxInBreaks = beatmap.GeneralSettings.letterbox,
                    WidescreenStoryboard = beatmap.GeneralSettings.widescreenSupport,
                    PreviewTime = beatmap.GeneralSettings.previewTime,
                    PreviewTimeFormatted = Timestamp.Get(beatmap.GeneralSettings.previewTime),
                    UseSkinSprites = hasStoryboard
                        ? beatmap.GeneralSettings.useSkinSprites.ToString()
                        : null,
                    SkinPreference = beatmap.GeneralSettings.skinPreference,
                    EpilepsyWarning = hasVideoOrStoryboard
                        ? beatmap.GeneralSettings.epilepsyWarning.ToString()
                        : null,
                };
            })
            .ToList();
    }

    private static List<DifficultyDifficultySettings> GetDifficultySettings(BeatmapSet beatmapSet)
    {
        return beatmapSet
            .InOverviewOrder()
            .Select(beatmap =>
            {
                var mode = beatmap.GeneralSettings.mode;
                var isTaiko = mode == Beatmap.Mode.Taiko;
                var isMania = mode == Beatmap.Mode.Mania;

                return new DifficultyDifficultySettings
                {
                    Version = beatmap.MetadataSettings.version,
                    Mode = mode.ToString(),
                    HpDrain = beatmap.DifficultySettings.hpDrain,
                    CircleSize = isTaiko
                        ? null
                        : beatmap.DifficultySettings.circleSize.ToString(
                            CultureInfo.InvariantCulture
                        ),
                    OverallDifficulty = beatmap.DifficultySettings.overallDifficulty,
                    ApproachRate = isMania
                        ? null
                        : beatmap.DifficultySettings.approachRate.ToString(
                            CultureInfo.InvariantCulture
                        ),
                    SliderTickRate = isMania
                        ? null
                        : beatmap.DifficultySettings.sliderTickRate.ToString(
                            CultureInfo.InvariantCulture
                        ),
                    SliderVelocity = isMania
                        ? null
                        : beatmap.DifficultySettings.sliderMultiplier.ToString(
                            CultureInfo.InvariantCulture
                        ),
                };
            })
            .ToList();
    }

    private static DifficultyOverviewDifficulty GetDifficultyOverviewDifficulty(
        Beatmap beatmap,
        int msPerPeak
    )
    {
        // Single timed pass per diff (cached on the beatmap); used for SR curve + skill strain charts.
        var timedAttributes = beatmap.EnsureTimedAttributesCalculated().ToList();
        var pointCount = GetSamplePointCount(beatmap, timedAttributes, msPerPeak);

        return new DifficultyOverviewDifficulty
        {
            Label = beatmap.MetadataSettings.version,
            Version = beatmap.MetadataSettings.version,
            Mode = beatmap.GeneralSettings.mode.ToString(),
            DifficultyLevel = beatmap.GetDifficulty().ToString(),
            StarRating = beatmap.StarRating,
            StarRatingSamples = GetStarRatingSamples(
                beatmap,
                timedAttributes,
                pointCount,
                msPerPeak
            ),
            SliderVelocitySamples = GetSliderVelocitySamples(beatmap),
            VolumeSamples = GetVolumeSamples(beatmap),
            Skills = GetSkillSamples(beatmap, pointCount, msPerPeak),
        };
    }

    /// <summary>
    ///     Keeps chart payloads bounded on marathon maps while staying at 400 ms on shorter ones.
    /// </summary>
    private static int ResolveMsPerPeak(IEnumerable<Beatmap> beatmaps)
    {
        var maxEndTimeMs = beatmaps.Select(GetMapEndTimeMs).DefaultIfEmpty(0).Max();
        if (maxEndTimeMs <= 0)
            return MsPerPeak;

        var pointsAtBaseInterval = (int)Math.Ceiling(maxEndTimeMs / MsPerPeak) + 1;
        if (pointsAtBaseInterval <= MaxSamplePoints)
            return MsPerPeak;

        var msPerPeak = (int)Math.Ceiling(maxEndTimeMs / (MaxSamplePoints - 1));
        return Math.Max(MsPerPeak, (int)Math.Ceiling(msPerPeak / 50.0) * 50);
    }

    private static int GetSamplePointCount(
        Beatmap beatmap,
        List<osu.Game.Rulesets.Difficulty.TimedDifficultyAttributes> timedAttributes,
        int msPerPeak
    )
    {
        if (timedAttributes.Count == 0)
            return 0;

        var finalTime = GetFinalSampleTimeMs(beatmap, timedAttributes);
        return Math.Max(1, (int)Math.Ceiling(finalTime / msPerPeak) + 1);
    }

    private static double GetMapEndTimeMs(Beatmap beatmap)
    {
        return beatmap
            .TimingLines.Select(timingLine => timingLine.Offset)
            .Concat(beatmap.HitObjects.Select(hitObject => hitObject.GetEndTime()))
            .DefaultIfEmpty(0)
            .Max();
    }

    private static double GetFinalSampleTimeMs(
        Beatmap beatmap,
        List<osu.Game.Rulesets.Difficulty.TimedDifficultyAttributes> timedAttributes
    )
    {
        return beatmap
            .HitObjects.Select(hitObject => hitObject.GetEndTime())
            .Append(timedAttributes[^1].Time)
            .Max();
    }

    private static List<DifficultySamplePoint> GetStarRatingSamples(
        Beatmap beatmap,
        List<osu.Game.Rulesets.Difficulty.TimedDifficultyAttributes> timedAttributes,
        int pointCount,
        int msPerPeak
    )
    {
        if (timedAttributes.Count == 0 || pointCount == 0)
            return [];

        var samples = new List<DifficultySamplePoint>(pointCount);

        var timedIndex = 0;
        var currentStarRating = 0d;

        for (var index = 0; index < pointCount; index++)
        {
            var sampleTime = index * msPerPeak;

            while (
                timedIndex < timedAttributes.Count && timedAttributes[timedIndex].Time <= sampleTime
            )
            {
                currentStarRating = timedAttributes[timedIndex].Attributes.StarRating;
                timedIndex++;
            }

            samples.Add(
                new DifficultySamplePoint { TimeMs = sampleTime, Value = currentStarRating }
            );
        }

        return samples;
    }

    private static List<DifficultySamplePoint> GetSliderVelocitySamples(Beatmap beatmap)
    {
        if (beatmap.GeneralSettings.mode == Beatmap.Mode.Mania)
            return [];

        if (beatmap.TimingLines.Count == 0)
            return [];

        return BuildTimingLineChangeSamples(
            beatmap,
            beatmap.GetSvChanges(),
            timeMs => beatmap.GetTimingLine(timeMs)?.SvMult ?? 1.0
        );
    }

    private static List<DifficultySamplePoint> GetVolumeSamples(Beatmap beatmap)
    {
        if (beatmap.TimingLines.Count == 0)
            return [];

        return BuildTimingLineChangeSamples(
            beatmap,
            beatmap.GetVolumeChanges(),
            timeMs => beatmap.GetTimingLine(timeMs)?.Volume ?? 100.0
        );
    }

    private static List<DifficultySamplePoint> BuildTimingLineChangeSamples(
        Beatmap beatmap,
        List<TimingLine> changes,
        Func<double, double> getValueAt
    )
    {
        var endTimeMs = GetMapEndTimeMs(beatmap);
        if (endTimeMs <= 0)
            return [];

        var samples = new List<DifficultySamplePoint>
        {
            new() { TimeMs = 0, Value = getValueAt(0) },
        };

        foreach (var line in changes)
        {
            if (samples[^1].TimeMs.AlmostEqual(line.Offset))
            {
                samples[^1] = new DifficultySamplePoint
                {
                    TimeMs = line.Offset,
                    Value = getValueAt(line.Offset),
                };
            }
            else
            {
                samples.Add(
                    new DifficultySamplePoint
                    {
                        TimeMs = line.Offset,
                        Value = getValueAt(line.Offset),
                    }
                );
            }
        }

        var lastValue = getValueAt(endTimeMs);
        if (!samples[^1].TimeMs.AlmostEqual(endTimeMs))
        {
            samples.Add(new DifficultySamplePoint { TimeMs = endTimeMs, Value = lastValue });
        }
        else
        {
            samples[^1] = new DifficultySamplePoint { TimeMs = endTimeMs, Value = lastValue };
        }

        return samples;
    }

    private static List<DifficultySkillData> GetSkillSamples(
        Beatmap beatmap,
        int pointCount,
        int msPerPeak
    )
    {
        if (pointCount == 0)
            return [];

        return beatmap
            .Skills.Select(skill => new DifficultySkillData
            {
                SkillName = GetSkillName(skill, beatmap),
                StrainSamples = ResampleToGrid(
                    SkillStrainTimeline.Build(skill, beatmap),
                    pointCount,
                    msPerPeak
                ),
                DifficultyValue = skill.DifficultyValue(),
            })
            // A skill with nothing to anchor to (e.g. an empty diff) has no timeline to chart.
            .Where(data => data.StrainSamples.Count > 0)
            .ToList();
    }

    /// <summary>
    ///     Flattens a skill's difficulty intervals onto the chart's uniform sample grid. Each sample
    ///     at <c>t</c> is the highest value over <c>[t, t + msPerPeak)</c>, so spikes shorter than the
    ///     grid still show up (rather than being missed by a point-in-time read) and the "Peak" stat
    ///     matches the highest point actually drawn. Stretches with no intervals stay at zero, which is
    ///     what makes breaks read as gaps.
    /// </summary>
    private static List<DifficultySamplePoint> ResampleToGrid(
        List<StrainInterval> intervals,
        int pointCount,
        int msPerPeak
    )
    {
        if (intervals.Count == 0)
            return [];

        var samples = new List<DifficultySamplePoint>(pointCount);
        var intervalIndex = 0;

        for (var index = 0; index < pointCount; index++)
        {
            var bucketStart = (double)index * msPerPeak;
            var bucketEnd = bucketStart + msPerPeak;

            // Intervals are chronological and contiguous, so the scan only ever moves forward.
            while (
                intervalIndex < intervals.Count && intervals[intervalIndex].EndTime <= bucketStart
            )
                intervalIndex++;

            var value = 0d;
            for (
                var scanIndex = intervalIndex;
                scanIndex < intervals.Count && intervals[scanIndex].StartTime < bucketEnd;
                scanIndex++
            )
                value = Math.Max(value, intervals[scanIndex].Value);

            samples.Add(new DifficultySamplePoint { TimeMs = bucketStart, Value = value });
        }

        return samples;
    }

    private static string GetSkillName(Skill skill, Beatmap beatmap) =>
        SkillNameFormatter.GetSkillName(skill, beatmap);

    private static double GetTimelineStartTime(BeatmapSet beatmapSet)
    {
        var minTimes = new List<double>();

        foreach (var beatmap in beatmapSet.InOverviewOrder())
        {
            if (beatmap.HitObjects.Count > 0)
                minTimes.Add(beatmap.HitObjects.Min(hitObject => hitObject.time));

            if (beatmap.TimingLines.Count > 0)
                minTimes.Add(beatmap.TimingLines.Min(timingLine => timingLine.Offset));
        }

        // Starts with the song, as nothing plays before it. Only a difficulty with something before
        // that (a timing line with a negative offset) starts it earlier, right at that point.
        return minTimes.Count == 0 ? 0 : Math.Min(0, minTimes.Min());
    }

    private static double GetTimelineEndTime(BeatmapSet beatmapSet)
    {
        var maxTimes = new List<double>();

        foreach (var beatmap in beatmapSet.InOverviewOrder())
        {
            if (beatmap.HitObjects.Count > 0)
                maxTimes.Add(beatmap.HitObjects.Max(hitObject => hitObject.GetEndTime()));

            if (beatmap.TimingLines.Count > 0)
                maxTimes.Add(beatmap.TimingLines.Max(timingLine => timingLine.Offset));
        }

        return maxTimes.Count == 0 ? TimelineMarginMs : maxTimes.Max() + TimelineMarginMs;
    }

    private static ObjectsOverviewDifficulty GetObjectsOverviewDifficulty(
        Beatmap beatmap,
        double globalEndTimeMs
    )
    {
        var timelineObjects = beatmap
            .HitObjects.Select(hitObject => new ObjectsTimelineObject
            {
                StartTimeMs = hitObject.time,
                EndTimeMs = hitObject.GetEndTime(),
                ObjectType = hitObject.GetObjectType(),
                HasFinishHitSound = hitObject.HasHitSound(HitObject.HitSounds.Finish),
                HitSoundFlags = GetObjectHitSoundFlags(hitObject),
                SliderBodyHitSoundFlags = GetSliderBodyHitSoundFlags(hitObject),
                ComboColourIndex = GetObjectComboColourIndex(beatmap, hitObject),
                ComboColourHex = GetObjectComboColourHex(beatmap, hitObject),
                Edges = hitObject
                    .GetEdgeTimes()
                    .Select(edgeTime => new ObjectsTimelineEdge
                    {
                        TimeMs = edgeTime,
                        PartName = hitObject.GetPartName(edgeTime),
                        HitSoundFlags = GetEdgeHitSoundFlags(hitObject, edgeTime),
                    })
                    .ToList(),
            })
            .ToList();

        var timelineSamples = beatmap
            .HitObjects.SelectMany(hitObject => BuildTimelineSamples(hitObject))
            .OrderBy(sample => sample.TimeMs)
            .ToList();

        var hitsoundGapPeriods = BuildHitsoundGapPeriods(beatmap);
        var hitsoundSections = BuildHitsoundSections(beatmap, globalEndTimeMs);

        var timingSegments = beatmap
            .TimingLines.OfType<UninheritedLine>()
            .Select(line => new ObjectsTimingSegment
            {
                StartTimeMs = line.Offset,
                EndTimeMs = Math.Max(
                    line.Offset,
                    beatmap.GetNextTimingLine<UninheritedLine>(line.Offset)?.Offset
                        ?? globalEndTimeMs
                ),
                OffsetMs = line.Offset,
                MsPerBeat = line.msPerBeat,
                Bpm = line.bpm,
                Meter = line.Meter,
                Sampleset = line.Sampleset.ToString(),
                CustomIndex = line.CustomIndex,
            })
            .Where(segment => segment.EndTimeMs > segment.StartTimeMs && segment.MsPerBeat > 0)
            .ToList();

        var breakPeriods = beatmap
            .Breaks.Select(@break => new ObjectsBreakPeriod
            {
                StartTimeMs = @break.GetRealStart(beatmap),
                EndTimeMs = @break.GetRealEnd(beatmap),
            })
            .Where(period => period.EndTimeMs > period.StartTimeMs)
            .ToList();

        var snappingCounts = Beatmap.SnapDivisors.ToDictionary(divisor => divisor, _ => 0);
        var snappingEdgeTimes = Beatmap.SnapDivisors.ToDictionary(
            divisor => divisor,
            _ => new List<double>()
        );
        var edgeCount = 0;
        var unsnappedCount = 0;
        var unsnappedEdgeTimes = new List<double>();

        // Without any red line there is nothing to snap to.
        var hasTiming = beatmap.TimingLines.Any(line => line.Uninherited);

        foreach (var hitObject in beatmap.HitObjects)
        {
            foreach (var edgeTime in hitObject.GetEdgeTimes())
            {
                if (hitObject is Spinner || !hasTiming)
                {
                    continue;
                }

                edgeCount++;

                var unsnapIssue = beatmap.GetUnsnapIssue(edgeTime);
                if (unsnapIssue != null)
                {
                    unsnappedCount++;
                    unsnappedEdgeTimes.Add(edgeTime);
                    continue;
                }

                var divisor = beatmap.GetLowestDivisor(edgeTime);
                if (snappingCounts.ContainsKey(divisor))
                {
                    snappingCounts[divisor]++;
                    snappingEdgeTimes[divisor].Add(edgeTime);
                }
            }
        }

        var totalSnapPoints = Math.Max(1, edgeCount);
        var objectTypes = BuildObjectTypeBreakdown(beatmap);
        var columnUsage = BuildColumnUsage(beatmap);

        return new ObjectsOverviewDifficulty
        {
            Version = beatmap.MetadataSettings.version,
            Mode = beatmap.GeneralSettings.mode.ToString(),
            StarRating = beatmap.StarRating,
            ObjectCount = beatmap.HitObjects.Count,
            EdgeCount = edgeCount,
            UnsnappedCount = unsnappedCount,
            UnsnappedPercentage = edgeCount > 0 ? unsnappedCount * 100d / totalSnapPoints : 0,
            BreakPeriods = breakPeriods,
            TimelineObjects = timelineObjects,
            TimingSegments = timingSegments,
            UnsnappedEdgeTimesMs = unsnappedEdgeTimes,
            TimelineSamples = timelineSamples,
            HitsoundGapPeriods = hitsoundGapPeriods,
            HitsoundSections = hitsoundSections,
            Snappings = Beatmap
                .SnapDivisors.Select(divisor => new ObjectsSnappingBucket
                {
                    Divisor = divisor,
                    Label = $"1/{divisor}",
                    Count = snappingCounts[divisor],
                    Percentage =
                        edgeCount > 0 ? snappingCounts[divisor] * 100d / totalSnapPoints : 0,
                    EdgeTimesMs = snappingEdgeTimes[divisor],
                })
                .ToList(),
            ObjectTypes = objectTypes,
            ColumnUsage = columnUsage,
        };
    }

    /// <summary> Per-column object counts for mania, mirroring what the column usage check evaluates. </summary>
    private static List<ObjectsColumnUsage>? BuildColumnUsage(Beatmap beatmap)
    {
        if (beatmap.GeneralSettings.mode != Beatmap.Mode.Mania)
            return null;

        var keys = (int)beatmap.DifficultySettings.circleSize;

        if (keys <= 0)
            return null;

        var noteCounts = new int[keys];
        var holdNoteCounts = new int[keys];

        foreach (var hitObject in beatmap.HitObjects)
        {
            var column = ManiaExtensions.GetColumn(hitObject, keys);

            if (hitObject is HoldNote)
                holdNoteCounts[column]++;
            else
                noteCounts[column]++;
        }

        var total = Math.Max(1, beatmap.HitObjects.Count);

        return Enumerable
            .Range(0, keys)
            .Select(column => new ObjectsColumnUsage
            {
                Column = column + 1,
                NoteCount = noteCounts[column],
                HoldNoteCount = holdNoteCounts[column],
                TotalCount = noteCounts[column] + holdNoteCounts[column],
                Percentage = (noteCounts[column] + holdNoteCounts[column]) * 100d / total,
            })
            .ToList();
    }

    private static List<ObjectsTypeBucket> BuildObjectTypeBreakdown(Beatmap beatmap)
    {
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        var entriesByLabel = new Dictionary<string, List<ObjectsTypeEntry>>(StringComparer.Ordinal);

        void Add(string label, double timeMs, string detail)
        {
            counts[label] = counts.GetValueOrDefault(label) + 1;

            if (!entriesByLabel.TryGetValue(label, out var entries))
            {
                entries = [];
                entriesByLabel[label] = entries;
            }

            entries.Add(new ObjectsTypeEntry { TimeMs = timeMs, Detail = detail });
        }

        switch (beatmap.GeneralSettings.mode)
        {
            case Beatmap.Mode.Standard:
                foreach (var hitObject in beatmap.HitObjects)
                {
                    switch (hitObject.GetObjectType())
                    {
                        case "Circle":
                            Add("Circles", hitObject.time, "Circle");
                            break;
                        case "Slider":
                            Add("Sliders", hitObject.time, "Slider");
                            break;
                        case "Spinner":
                            Add("Spinners", hitObject.time, "Spinner");
                            break;
                    }
                }
                break;

            case Beatmap.Mode.Taiko:
                foreach (var hitObject in beatmap.HitObjects)
                {
                    switch (hitObject)
                    {
                        case Spinner:
                            Add("Spinners", hitObject.time, "Spinner");
                            break;
                        case Slider:
                            Add("Sliders", hitObject.time, "Slider");
                            break;
                        case Circle:
                            var isKat =
                                hitObject.HasHitSound(HitObject.HitSounds.Clap)
                                || hitObject.HasHitSound(HitObject.HitSounds.Whistle);
                            var isBig = hitObject.IsFinisher();
                            var detail = isBig
                                ? isKat
                                    ? "Big Kat"
                                    : "Big Don"
                                : isKat
                                    ? "Kat"
                                    : "Don";
                            var label = isBig
                                ? isKat
                                    ? "Big Kats"
                                    : "Big Dons"
                                : isKat
                                    ? "Kats"
                                    : "Dons";

                            Add(label, hitObject.time, detail);
                            break;
                    }
                }
                break;

            case Beatmap.Mode.Catch:
                foreach (var hitObject in beatmap.HitObjects)
                {
                    switch (hitObject)
                    {
                        case Fruit:
                            Add("Fruits", hitObject.time, "Fruit");
                            break;
                        case Bananas:
                            Add("Spinners", hitObject.time, "Spinner");
                            break;
                        case JuiceStream juiceStream:
                            Add("Slider heads", juiceStream.time, "Slider head");
                            foreach (var part in juiceStream.Parts)
                            {
                                var partLabel = part.Kind switch
                                {
                                    JuiceStream.JuiceStreamPart.PartKind.Repeat => "Slider repeats",
                                    JuiceStream.JuiceStreamPart.PartKind.Tail => "Slider tails",
                                    _ => "Drops",
                                };
                                Add(partLabel, part.time, part.GetNoteTypeName());
                            }
                            break;
                    }
                }
                break;

            case Beatmap.Mode.Mania:
                foreach (var hitObject in beatmap.HitObjects)
                {
                    if (hitObject is HoldNote)
                        Add("Hold Notes", hitObject.time, "Hold Note");
                    else
                        Add("Notes", hitObject.time, "Note");
                }
                break;
        }

        var total = Math.Max(1, counts.Values.Sum());
        return counts
            .Select(entry => new ObjectsTypeBucket
            {
                Label = entry.Key,
                Count = entry.Value,
                Percentage = entry.Value * 100d / total,
                Entries = entriesByLabel[entry.Key]
                    .OrderBy(typeEntry => typeEntry.TimeMs)
                    .ThenBy(typeEntry => typeEntry.Detail, StringComparer.Ordinal)
                    .ToList(),
            })
            .OrderByDescending(bucket => bucket.Count)
            .ThenBy(bucket => bucket.Label, StringComparer.Ordinal)
            .ToList();
    }

    private static int? GetObjectComboColourIndex(Beatmap beatmap, HitObject hitObject)
    {
        if (hitObject is not Circle && hitObject is not Slider)
            return null;

        return beatmap.GeneralSettings.mode == Beatmap.Mode.Taiko
            ? null
            : beatmap.GetComboColourIndex(hitObject.time);
    }

    private static string? GetObjectComboColourHex(Beatmap beatmap, HitObject hitObject)
    {
        if (hitObject is not Circle && hitObject is not Slider)
            return null;

        if (beatmap.GeneralSettings.mode == Beatmap.Mode.Taiko)
        {
            if (hitObject is Slider)
                return "#FCBF1F";

            return
                hitObject.HasHitSound(HitObject.HitSounds.Clap)
                || hitObject.HasHitSound(HitObject.HitSounds.Whistle)
                ? "#448DAB"
                : "#EB452C";
        }

        var colourIndex = beatmap.GetComboColourIndex(hitObject.time);
        if (beatmap.ColourSettings.combos.Count > colourIndex)
        {
            var colour = beatmap.ColourSettings.combos[colourIndex];
            return $"#{(int)colour.X:X2}{(int)colour.Y:X2}{(int)colour.Z:X2}";
        }

        return "#7D7D7D";
    }

    private static int GetObjectHitSoundFlags(HitObject hitObject)
    {
        if (hitObject is Slider slider)
            return (int)slider.StartHitSound;

        return (int)hitObject.hitSound;
    }

    private static int GetSliderBodyHitSoundFlags(HitObject hitObject) =>
        hitObject is Slider slider ? (int)slider.hitSound : 0;

    private static int GetEdgeHitSoundFlags(HitObject hitObject, double edgeTime)
    {
        if (hitObject is Slider slider)
        {
            if (IsClose(hitObject.time, edgeTime))
                return (int)slider.StartHitSound;

            if (IsClose(slider.EndTime, edgeTime))
                return (int)slider.EndHitSound;

            var curveDuration = slider.GetCurveDuration();
            for (var i = 0; i < slider.ReverseHitSounds.Count; i++)
            {
                var reverseTime = hitObject.time + curveDuration * (i + 1);
                if (IsClose(reverseTime, edgeTime))
                    return (int)slider.ReverseHitSounds[i];
            }

            return 0;
        }

        return (int)hitObject.hitSound;
    }

    private static bool IsClose(double left, double right) =>
        left <= right + 2 && left >= right - 2;

    private static IEnumerable<ObjectsTimelineSample> BuildTimelineSamples(HitObject hitObject)
    {
        var objectType = hitObject.GetObjectType();
        var edgeTimes = hitObject.GetEdgeTimes().ToList();
        var isTaikoMap = hitObject.beatmap.GeneralSettings.mode == Beatmap.Mode.Taiko;

        foreach (var sample in hitObject.usedHitSamples)
        {
            // Standard objects also emit taiko conversion samples. Those use the object-level sampleset
            // and the timing line offset rather than the edge's own sampleset and time, so they would
            // masquerade as edge samples here and mask the real ones
            if (sample.Taiko && !isTaikoMap)
                continue;

            string? partName = null;
            var isBaseHitNormal = false;

            if (sample.HitSource == HitSample.HitSourceType.Edge)
            {
                var matchedEdge = edgeTimes
                    .Select(edgeTime => (double?)edgeTime)
                    .FirstOrDefault(edgeTime => IsClose(edgeTime!.Value, sample.Time));

                if (matchedEdge is { } edgeTime)
                {
                    partName = hitObject.GetPartName(edgeTime);
                    isBaseHitNormal =
                        sample.HitSound == HitObject.HitSounds.Normal
                        && sample.Sampleset == GetEdgeSampleset(hitObject, edgeTime);
                }
            }

            yield return new ObjectsTimelineSample
            {
                TimeMs = sample.Time,
                Source = sample.HitSource.ToString(),
                HitSound = FormatHitSound(sample.HitSound),
                Sampleset = sample.Sampleset?.ToString() ?? "Normal",
                CustomIndex = sample.CustomIndex,
                PartName = partName,
                ObjectType = objectType,
                IsBaseHitNormal = isBaseHitNormal,
            };
        }
    }

    /// <summary>
    ///     Returns the hitnormal sampleset of the given edge (i.e. ignoring the addition, which never
    ///     affects hitnormal). Returns null if the time does not line up with an edge.
    /// </summary>
    private static HitSample.SamplesetType? GetEdgeSampleset(HitObject hitObject, double edgeTime)
    {
        if (hitObject is Slider slider)
        {
            if (IsClose(hitObject.time, edgeTime))
                return slider.GetStartSampleset();

            if (IsClose(slider.EndTime, edgeTime))
                return slider.GetEndSampleset();

            var curveDuration = slider.GetCurveDuration();
            for (var i = 0; i < slider.ReverseHitSounds.Count; i++)
            {
                var reverseTime = hitObject.time + curveDuration * (i + 1);
                if (IsClose(reverseTime, edgeTime))
                    return slider.GetReverseSampleset(i);
            }

            return null;
        }

        if (IsClose(hitObject.time, edgeTime))
            return hitObject.GetStartSampleset();

        if (IsClose(hitObject.GetEndTime(), edgeTime))
            return hitObject.GetEndSampleset();

        return null;
    }

    private static string? FormatHitSound(HitObject.HitSounds? hitSound)
    {
        if (hitSound is null or HitObject.HitSounds.None)
            return null;

        return hitSound.ToString();
    }

    private static List<ObjectsHitsoundSection> BuildHitsoundSections(
        Beatmap beatmap,
        double globalEndTimeMs
    )
    {
        var sections = new List<ObjectsHitsoundSection>();
        foreach (var line in beatmap.TimingLines.OrderBy(line => line.Offset))
        {
            var sampleset = line.Sampleset.ToString();
            var volume = (int)Math.Round(line.Volume);
            var last = sections.LastOrDefault();
            if (
                last != null
                && last.Sampleset == sampleset
                && last.CustomIndex == line.CustomIndex
                && last.Volume == volume
                && last.Kiai == line.Kiai
            )
                continue;

            // A line at the same time as the previous one replaces it, as only the last one applies.
            if (last != null && Math.Abs(last.StartTimeMs - line.Offset) < 1)
                sections.RemoveAt(sections.Count - 1);
            else if (last != null)
                last.EndTimeMs = line.Offset;

            sections.Add(
                new ObjectsHitsoundSection
                {
                    StartTimeMs = line.Offset,
                    EndTimeMs = globalEndTimeMs,
                    Sampleset = sampleset,
                    CustomIndex = line.CustomIndex,
                    Volume = volume,
                    Kiai = line.Kiai,
                }
            );
        }

        if (sections.Count > 0)
            sections[^1].EndTimeMs = Math.Max(sections[^1].StartTimeMs, globalEndTimeMs);
        return sections;
    }

    /// <summary>
    ///     Long stretches without a whistle, finish, clap or sampleset change, including one that lasts until the
    ///     final object. The plain hitnormal always plays, so having it saved on an object doesn't end a stretch.
    /// </summary>
    private static List<ObjectsHitsoundGapPeriod> BuildHitsoundGapPeriods(Beatmap beatmap)
    {
        const int warningTotal = 10000;
        const int warningTime = 8 * 1500;
        const int warningObject = 2 * 200;
        const HitObject.HitSounds additions =
            HitObject.HitSounds.Whistle | HitObject.HitSounds.Finish | HitObject.HitSounds.Clap;

        var gaps = new List<ObjectsHitsoundGapPeriod>();
        if (beatmap.HitObjects.Count == 0)
            return gaps;

        var gapStart = beatmap.HitObjects.First().time;
        var lastTime = gapStart;
        var objectsPassed = 0;
        HitSample.SamplesetType? prevSample = null;

        void ApplyFeedbackUpdate(
            HitObject.HitSounds hitSound,
            HitSample.SamplesetType sampleset,
            double time
        )
        {
            prevSample ??= sampleset;
            lastTime = time;

            if ((hitSound & additions) != 0 || sampleset != prevSample)
            {
                TryRecordGap(
                    gapStart,
                    time,
                    objectsPassed,
                    warningTotal,
                    warningTime,
                    warningObject,
                    gaps
                );
                gapStart = time;
                objectsPassed = 0;
                prevSample = sampleset;
            }
            else
            {
                objectsPassed++;
            }
        }

        foreach (var hitObject in beatmap.HitObjects)
        {
            switch (hitObject)
            {
                case Circle:
                    ApplyFeedbackUpdate(
                        hitObject.hitSound,
                        hitObject.GetSampleset(),
                        hitObject.time
                    );
                    break;

                case Slider slider:
                    ApplyFeedbackUpdate(
                        slider.StartHitSound,
                        slider.GetStartSampleset(),
                        slider.time
                    );

                    for (var reverseIndex = 0; reverseIndex < slider.EdgeAmount - 1; reverseIndex++)
                    {
                        ApplyFeedbackUpdate(
                            slider.ReverseHitSounds.ElementAtOrDefault(reverseIndex),
                            slider.GetReverseSampleset(reverseIndex),
                            Math.Floor(slider.time + slider.GetCurveDuration() * (reverseIndex + 1))
                        );
                    }

                    ApplyFeedbackUpdate(
                        slider.EndHitSound,
                        slider.GetEndSampleset(),
                        slider.EndTime
                    );
                    break;
            }
        }

        // Nothing ends the last stretch, which on a map without hit sounds is the whole map.
        TryRecordGap(
            gapStart,
            lastTime,
            objectsPassed,
            warningTotal,
            warningTime,
            warningObject,
            gaps
        );

        return gaps;
    }

    private static void TryRecordGap(
        double gapStart,
        double gapEnd,
        int objectsPassed,
        int warningTotal,
        int warningTime,
        int warningObject,
        List<ObjectsHitsoundGapPeriod> gaps
    )
    {
        var timeDifference = gapEnd - gapStart;
        if (timeDifference <= 0)
            return;

        var timeScore = timeDifference;
        var objectScore = objectsPassed * 200.0;

        if (
            timeScore + objectScore > warningTotal
            && timeScore > warningTime
            && objectScore > warningObject
        )
        {
            gaps.Add(new ObjectsHitsoundGapPeriod { StartTimeMs = gapStart, EndTimeMs = gapEnd });
        }
    }
}
