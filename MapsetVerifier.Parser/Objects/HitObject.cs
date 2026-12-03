using System.Globalization;
using System.Numerics;
using MapsetVerifier.Parser.Exceptions;
using MapsetVerifier.Parser.Objects.HitObjects;
using MapsetVerifier.Parser.Objects.TimingLines;
using MapsetVerifier.Parser.Statics;
using MathNet.Numerics;

namespace MapsetVerifier.Parser.Objects
{
    public class HitObject
    {
        /// <summary> Anything further away (in px) is refused by the game as well, and would take forever to work out. </summary>
        protected const float MaxCoordinate = 131072;

        /// <summary> Determines which sounds will be played as feedback (can be combined, bitflags). </summary>
        [Flags]
        public enum HitSounds
        {
            None = 0,
            Normal = 1,
            Whistle = 2,
            Finish = 4,
            Clap = 8,
        }

        private static readonly HitSounds[] AllHitSounds = Enum.GetValues<HitSounds>();

        /// <summary> Determines the properties of the hit object (can be combined, bitflags). </summary>
        [Flags]
        public enum Types
        {
            Circle = 1,
            Slider = 2,
            NewCombo = 4,
            Spinner = 8,
            ComboSkip1 = 16,
            ComboSkip2 = 32,
            ComboSkip3 = 64,
            ManiaHoldNote = 128,
        }

        // 131,304,1166,1,0,0:0:0:0:                                        circle
        // 319,179,1392,6,0,L|389:160,2,62.5,2|0|0,0:0|0:0|0:0,0:0:0:0:     slider
        // 256,192,187300,12,0,188889,1:0:0:0:                              spinner

        // x, y, time, typeFlags, hitsound, extras                                                                               circle
        // x, y, time, typeFlags, hitsound, (sliderPath, edgeAmount, pixelLength, hitsoundEdges, additionEdges,) extras          slider
        // x, y, time, typeFlags, hitsound, (endTime,) extras                                                                    spinner

        public readonly Beatmap beatmap;

        /// <summary>
        ///     The game's count of combos up to this object, colour skips included, or null in modes without combo
        ///     colours. See <see cref="Beatmap.GetComboColourIndex" />.
        /// </summary>
        internal int? GameComboIndex { get; set; }
        public readonly string code;
        private int hitObjectIndex;

        public readonly double time;
        public readonly Types type;
        public readonly HitSounds hitSound;

        // extras
        // not all file versions have these, so they need to be nullable
        public readonly HitSample.SamplesetType addition;
        public readonly HitSample.SamplesetType sampleset;
        public readonly int? customIndex;
        public readonly int? volume;
        public readonly string? filename;

        public List<HitSample> usedHitSamples = new();

        public HitObject(string[] args, Beatmap beatmap)
        {
            this.beatmap = beatmap;
            code = string.Join(",", args);

            Position = GetPosition(args);

            time = GetTime(args);
            type = GetTypeFlags(args);
            hitSound = GetHitSound(args);

            // extras
            var extras = GetExtras(args);

            if (extras != null)
            {
                // custom index and volume are by default 0 if there are edge hitsounds or similar
                sampleset = extras.Item1;
                addition = extras.Item2;
                customIndex = extras.Item3 == 0 ? null : extras.Item3;
                volume = extras.Item4 == 0 ? null : extras.Item4;

                // hitsound filenames only apply to circles and hold notes
                var hitSoundFile = extras.Item5;

                if (
                    hitSoundFile.Trim() != ""
                    && (HasType(Types.Circle) || HasType(Types.ManiaHoldNote))
                )
                    filename = PathStatic.ParsePath(hitSoundFile, false, true);
            }

            // Sliders and spinners include additional edges which support hit sounding, so we
            // should handle that after those edges are initialized in Slider/Spinner instead.
            if (this is not Slider && this is not Spinner)
                usedHitSamples = GetUsedHitSamples().ToList();
        }

        public virtual Vector2 Position { get; }

        /*
         *  Parsing
         */

        private Vector2 GetPosition(string[] args)
        {
            var x = float.Parse(args[0], CultureInfo.InvariantCulture);
            var y = float.Parse(args[1], CultureInfo.InvariantCulture);

            if (Math.Abs(x) > MaxCoordinate || Math.Abs(y) > MaxCoordinate)
                throw new FormatException("The position is further away than the game reads.");

            return new Vector2(x, y);
        }

        private double GetTime(string[] args) => ParseTime(args[2]);

        /// <summary> The game reads whole numbers here, so anything that isn't a number can't be a time. </summary>
        protected static double ParseTime(string time)
        {
            var parsedTime = double.Parse(time, CultureInfo.InvariantCulture);

            // Not true for NaN either.
            if (!(Math.Abs(parsedTime) <= int.MaxValue))
                throw new FormatException($"{time} is not a time.");

            return parsedTime;
        }

        private Types GetTypeFlags(string[] args) => (Types)int.Parse(args[3]);

        private HitSounds GetHitSound(string[] args) => (HitSounds)int.Parse(args[4]);

        private Tuple<
            HitSample.SamplesetType,
            HitSample.SamplesetType,
            int?,
            int?,
            string
        >? GetExtras(string[] args)
        {
            var extras = args.Last();

            // Hold notes have "endTime:extras" as format.
            var index = HasType(Types.ManiaHoldNote) ? 1 : 0;

            // The sample is optional, in which case a slider ends with its edge sets ("0:0|0:0").
            if (extras.Contains(":") && !(HasType(Types.Slider) && extras.Contains('|')))
            {
                var samplesetValue = (HitSample.SamplesetType)int.Parse(extras.Split(':')[index]);
                var additionsValue = (HitSample.SamplesetType)
                    int.Parse(extras.Split(':')[index + 1]);
                int? customIndexValue = int.Parse(extras.Split(':')[index + 2]);

                // Does not exist in file v11.
                int? volumeValue = null;

                if (extras.Split(':').Count() > index + 3)
                    volumeValue = int.Parse(extras.Split(':')[index + 3]);

                var filenameValue = "";

                if (extras.Split(':').Count() > index + 4)
                    filenameValue = extras.Split(':')[index + 4];

                return Tuple.Create(
                    samplesetValue,
                    additionsValue,
                    customIndexValue,
                    volumeValue,
                    filenameValue
                );
            }

            return null;
        }

        /*
         *  Next / Prev
         */

        /// <summary> Returns the index of this hit object in the beatmap's hit object list, O(1). </summary>
        public int GetHitObjectIndex() => hitObjectIndex;

        /// <summary>
        ///     Sets the index of this hit object. This should reflect the index in the hit object list of the beatmap.
        ///     Only use this if you're changing the order of objects or adding new ones after parsing.
        /// </summary>
        public void SetHitObjectIndex(int index) => hitObjectIndex = index;

        /// <summary>
        ///     Returns the next hit object in the hit objects list, if any,
        ///     otherwise null, O(1). Optionally skips concurrent objects.
        /// </summary>
        public HitObject? Next(bool skipConcurrent = false)
        {
            for (var i = hitObjectIndex + 1; i < beatmap.HitObjects.Count; ++i)
            {
                var next = beatmap.HitObjects[i];

                if (!skipConcurrent || !next.time.AlmostEqual(time))
                    return next;
            }

            return null;
        }

        /// <summary>
        ///     Returns the previous hit object in the hit objects list, if any,
        ///     otherwise null, O(1). Optionally skips concurrent objects.
        /// </summary>
        public HitObject? Prev(bool skipConcurrent = false)
        {
            for (var i = hitObjectIndex - 1; i >= 0; --i)
            {
                var prev = beatmap.HitObjects[i];

                if (!skipConcurrent || !prev.time.AlmostEqual(time))
                    return prev;
            }

            return null;
        }

        /*
         *  Utility
         */

        /// <summary> Returns whether a hit object code has the given type. </summary>
        public static bool HasType(string[] args, Types type) =>
            ((Types)int.Parse(args[3]) & type) != 0;

        public bool HasType(Types type) => (this.type & type) != 0;

        /// <summary> Returns whether the hit object has a hit sound, or optionally a certain type of hit sound. </summary>
        public bool HasHitSound(HitSounds? hitSound = null) =>
            hitSound is { } some ? (this.hitSound & some) != 0 : this.hitSound > 0;

        /// <summary>
        /// Returns all hit sounds applied to this hit object.
        /// </summary>
        public IEnumerable<HitSounds> GetHitSounds()
        {
            return Enum.GetValues<HitSounds>().Where(sound => sound != 0 && HasHitSound(sound));
        }

        /// <summary>
        /// Returns the difference in time between the end of this object and the start of the next object.
        /// </summary>
        public double GetPrevDeltaTime(HitObject previous)
        {
            return time - previous.GetEndTime();
        }

        /// <summary> Returns the difference in distance between the start of this object and the end of the previous object. </summary>
        public double GetPrevDistance(HitObject previous)
        {
            var prevPosition = previous.Position;

            if (previous is Slider slider)
                prevPosition = slider.EndPosition;

            return (Position - prevPosition).Length();
        }

        /// <summary>
        ///     Returns the points in time where heads, tails or reverses exist (i.e. the start, end or reverses of any
        ///     object).
        /// </summary>
        public IEnumerable<double> GetEdgeTimes()
        {
            // Head counts as an edge.
            yield return time;

            if (this is Slider slider)
                for (var i = 0; i < slider.EdgeAmount; ++i)
                    yield return time + slider.GetCurveDuration() * (i + 1);

            if (this is Spinner spinner)
                yield return spinner.endTime;

            if (this is HoldNote holdNote)
                yield return holdNote.endTime;
        }

        /// <summary> Returns the custom index for the object, if any, otherwise for the line, if any, otherwise 1. </summary>
        public int GetCustomIndex(TimingLine? line = null)
        {
            if (line == null)
                line = beatmap.GetTimingLine(time);

            return customIndex ?? line?.CustomIndex ?? 1;
        }

        /// <summary> Returns the effective sampleset of the hit object (body for sliders), optionally prioritizing the addition. </summary>
        public HitSample.SamplesetType GetSampleset(
            bool additionOverrides = false,
            double? specificTime = null,
            bool isSliderTick = false
        )
        {
            if (additionOverrides && addition != HitSample.SamplesetType.Auto)
                return addition;

            // Inherits from timing line if auto.
            if (sampleset == HitSample.SamplesetType.Auto)
            {
                var timingLine = beatmap.GetTimingLine(specificTime ?? time, true, isSliderTick);
                // Timing line should always exist so we should never fall back to Auto here.
                return timingLine?.Sampleset ?? HitSample.SamplesetType.Auto;
            }
            else
                return sampleset;
        }

        /// <summary>
        ///     Returns the effective sampleset of the head of the object, if applicable, otherwise null, optionally prioritizing
        ///     the addition.
        ///     Spinners have no start sample.
        /// </summary>
        public HitSample.SamplesetType? GetStartSampleset(bool additionOverrides = false) =>
            (this as Slider)?.GetStartSampleset(additionOverrides)
            ?? (this is Spinner ? null : GetSampleset(additionOverrides));

        /// <summary>
        ///     Returns the effective sampleset of the tail of the object, if applicable, otherwise null, optionally prioritizing
        ///     the addition.
        ///     Spinners have no start sample.
        /// </summary>
        public virtual HitSample.SamplesetType? GetEndSampleset(bool additionOverrides = false) =>
            (this as Slider)?.GetEndSampleset(additionOverrides)
            ?? (this is Spinner ? GetSampleset(additionOverrides) : null);

        /// <summary>
        ///     Returns the hit sound(s) of the head of the object, if applicable, otherwise null.
        ///     Spinners have no start sample.
        /// </summary>
        public HitSounds? GetStartHitSound() =>
            (this as Slider)?.StartHitSound ?? (this is Spinner ? null : hitSound);

        /// <summary>
        ///     Returns the hit sound(s) of the tail of the object, if it applicable, otherwise null.
        ///     Circles and hold notes have no end sample.
        /// </summary>
        public HitSounds? GetEndHitSound() =>
            (this as Slider)?.EndHitSound ?? (this as Spinner)?.hitSound;

        /// <summary>
        ///     Returns the hit sound(s) of the slide of the object, if applicable, otherwise null.
        ///     Circles, hold notes and spinners have no sliderslide.
        /// </summary>
        public HitSounds? GetSliderSlide() => (this as Slider)?.hitSound;

        /// <summary>
        ///     Returns all individual hit sounds used by a specific hit sound instnace,
        ///     excluding <see cref="HitSounds.None" />.
        /// </summary>
        private IEnumerable<HitSounds> SplitHitSound(HitSounds hitSound)
        {
            foreach (var individualHitSound in AllHitSounds)
                if ((hitSound & individualHitSound) != 0 && individualHitSound != HitSounds.None)
                    yield return individualHitSound;
        }

        private HitSample GetEdgeSample(
            double time,
            HitSample.SamplesetType? sampleset,
            HitSounds? hitSound
        )
        {
            var line = beatmap.GetTimingLine(time, true);

            // A custom index set on the object itself replaces the timing line's for all of its edges.
            return new HitSample(
                GetCustomIndex(line),
                sampleset ?? line!.Sampleset,
                hitSound,
                HitSample.HitSourceType.Edge,
                time
            );
        }

        /// <summary>
        ///     Returns the times at which slider body samples play during a slider.
        ///     Includes the slider start, each beat crossed while the slider is active, and any timing lines that begin inside the slider.
        /// </summary>
        private IEnumerable<double> GetSliderBodySampleTimes(Slider slider)
        {
            var sampleTimes = new SortedSet<double> { slider.time };

            foreach (
                var line in beatmap.TimingLines.Where(line =>
                    line.Offset > slider.time && line.Offset <= slider.EndTime
                )
            )
                sampleTimes.Add(line.Offset);

            foreach (var beatTime in GetBeatTimesAfter(slider.time, slider.EndTime))
                sampleTimes.Add(beatTime);

            return sampleTimes;
        }

        /// <summary> Returns beat start times strictly after <paramref name="startTime" /> up to <paramref name="endTime" />. </summary>
        private IEnumerable<double> GetBeatTimesAfter(double startTime, double endTime)
        {
            const int maxBeats = 512;
            var line = beatmap.GetTimingLine<UninheritedLine>(startTime);
            if (line == null)
                yield break;

            var beatTime = startTime - beatmap.GetOffsetIntoBeat(startTime, line) + line.msPerBeat;

            for (var i = 0; i < maxBeats && beatTime <= endTime + 1; ++i)
            {
                if (beatTime > startTime + 1)
                    yield return beatTime;

                var advanceFrom = beatTime;
                line = beatmap.GetTimingLine<UninheritedLine>(advanceFrom) ?? line;
                var nextBeat =
                    advanceFrom - beatmap.GetOffsetIntoBeat(advanceFrom, line) + line.msPerBeat;

                // Guard against floating-point stalls when already on a beat boundary.
                beatTime = nextBeat.AlmostEqual(advanceFrom)
                    ? advanceFrom + line.msPerBeat
                    : nextBeat;
            }
        }

        /// <summary> Returns all used combinations of customs, samplesets and hit sounds for this object. </summary>
        protected IEnumerable<HitSample> GetUsedHitSamples()
        {
            var mode = beatmap.GeneralSettings.mode;

            // Standard can be converted into taiko, so taiko samples could be used there too.
            if (mode is Beatmap.Mode.Taiko or Beatmap.Mode.Standard)
                foreach (var sample in GetUsedHitSamplesTaiko())
                    yield return sample;

            if (mode != Beatmap.Mode.Taiko)
                foreach (var sample in GetUsedHitSamplesNonTaiko())
                    yield return sample;
        }

        /// <summary>
        ///     Returns all used combinations of customs, samplesets and hit sounds for this object.
        ///     This assumes the game mode is not taiko (special rules apply to taiko only).
        /// </summary>
        private IEnumerable<HitSample> GetUsedHitSamplesNonTaiko()
        {
            // Spinners have no impact sound.
            if (this is not Spinner)
            {
                // Head
                foreach (
                    var splitStartHitSound in SplitHitSound(GetStartHitSound().GetValueOrDefault())
                )
                    yield return GetEdgeSample(time, GetStartSampleset(true), splitStartHitSound);

                yield return GetEdgeSample(time, GetStartSampleset(), HitSounds.Normal);
            }

            // Only sliders and spinners have a tail that plays hit sounds. Circles have no tail at all, and
            // hold notes can not have hit sounds on theirs.
            if (this is Slider or Spinner)
            {
                // Tail
                foreach (
                    var splitEndHitSound in SplitHitSound(GetEndHitSound().GetValueOrDefault())
                )
                    yield return GetEdgeSample(
                        GetEndTime(),
                        GetEndSampleset(true),
                        splitEndHitSound
                    );

                yield return GetEdgeSample(GetEndTime(), GetEndSampleset(), HitSounds.Normal);
            }

            if (this is Slider slider)
            {
                // Reverse
                for (var i = 0; i < slider.ReverseHitSounds.Count; ++i)
                {
                    HitSounds? reverseHitSound = slider.ReverseHitSounds.ElementAt(i);

                    var theoreticalStart = time - beatmap.GetTheoreticalUnsnap(time);
                    double reverseTime = Timestamp.Round(
                        theoreticalStart + slider.GetCurveDuration() * (i + 1)
                    );

                    foreach (
                        var splitReverseHitSound in SplitHitSound(
                            reverseHitSound.GetValueOrDefault()
                        )
                    )
                        yield return GetEdgeSample(
                            reverseTime,
                            slider.GetReverseSampleset(i, true),
                            splitReverseHitSound
                        );

                    yield return GetEdgeSample(
                        reverseTime,
                        slider.GetReverseSampleset(i),
                        HitSounds.Normal
                    );
                }

                // Body, only applies to standard. Catch has droplets instead of body. Taiko and mania have a body but play no background sound.
                if (beatmap.GeneralSettings.mode == Beatmap.Mode.Standard)
                    foreach (var bodyTime in GetSliderBodySampleTimes(slider))
                    {
                        var line = beatmap.GetTimingLine(bodyTime, true);
                        if (line == null)
                            continue;

                        // Priority: object sampleset > line sampleset
                        // The addition is ignored for sliderslides, it seems.
                        var effectiveSampleset =
                            sampleset != HitSample.SamplesetType.Auto ? sampleset : line.Sampleset;

                        // The regular sliderslide will always play regardless of using sliderwhistle.
                        yield return new HitSample(
                            line.CustomIndex,
                            effectiveSampleset,
                            HitSounds.None,
                            HitSample.HitSourceType.Body,
                            bodyTime
                        );

                        // Additions are not ignored for sliderwhistles, however.
                        if (slider.HasHitSound(HitSounds.Whistle))
                        {
                            var whistleSampleset =
                                addition != HitSample.SamplesetType.Auto
                                    ? addition
                                    : effectiveSampleset;

                            yield return new HitSample(
                                line.CustomIndex,
                                whistleSampleset,
                                HitSounds.Whistle,
                                HitSample.HitSourceType.Body,
                                bodyTime
                            );
                        }
                    }

                // Tick, only applies to standard and catch. Mania has no ticks, taiko sliders play regular impacts.
                if (
                    beatmap.GeneralSettings.mode == Beatmap.Mode.Standard
                    || beatmap.GeneralSettings.mode == Beatmap.Mode.Catch
                )
                    foreach (var tickTime in slider.SliderTickTimes)
                    {
                        // Slider ticks have 2 ms of hit sound leniency, unlike the 5 ms for circles and other objects.
                        var line = beatmap.GetTimingLine(tickTime, true, true);

                        // If no line exists, we use the default settings.
                        var resolvedCustomIndex = line?.CustomIndex ?? 1;

                        // Unlike the slider body (for sliderwhistles) and edges, slider ticks are unaffected by additions.
                        var resolvedSampleset = GetSampleset(false, tickTime, true);

                        // Defaults to normal if none is set (before any timing line).
                        if (resolvedSampleset == HitSample.SamplesetType.Auto)
                            resolvedSampleset = HitSample.SamplesetType.Normal;

                        yield return new HitSample(
                            resolvedCustomIndex,
                            resolvedSampleset,
                            null,
                            HitSample.HitSourceType.Tick,
                            tickTime
                        );
                    }
            }
        }

        /// <summary>
        ///     Returns all used combinations of customs, samplesets and hit sounds for this object.
        ///     Assumes the game mode is taiko (special rules apply).
        ///     <br></br><br></br>
        ///     Special Rules:<br></br>
        ///     - taiko-hitwhistle plays on big kat <br></br>
        ///     - taiko-hitfinish plays on big don <br></br>
        ///     - taiko-hitclap and taiko-hitnormal are always used as they play whenever the user presses keys
        /// </summary>
        public IEnumerable<HitSample> GetUsedHitSamplesTaiko()
        {
            var line = beatmap.GetTimingLine(time, true);
            if (line == null)
                throw new InvalidBeatmapDataException("Beatmap has no timing line.");

            yield return new HitSample(
                line.CustomIndex,
                line.Sampleset,
                HitSounds.Clap,
                HitSample.HitSourceType.Edge,
                line.Offset,
                true
            );
            yield return new HitSample(
                line.CustomIndex,
                line.Sampleset,
                HitSounds.Normal,
                HitSample.HitSourceType.Edge,
                line.Offset,
                true
            );

            var isKat = HasHitSound(HitSounds.Clap) || HasHitSound(HitSounds.Whistle);
            var isBig = HasHitSound(HitSounds.Finish);

            HitSounds resolvedHitSound;

            if (isBig)
                if (isKat)
                    resolvedHitSound = HitSounds.Whistle;
                else
                    resolvedHitSound = HitSounds.Finish;
            else if (isKat)
                resolvedHitSound = HitSounds.Clap;
            else
                resolvedHitSound = HitSounds.Normal;

            // In case the hit object's custom index/sampleset/additions are different from the timing line's.
            yield return new HitSample(
                GetCustomIndex(line),
                GetSampleset(true),
                resolvedHitSound,
                HitSample.HitSourceType.Edge,
                time,
                true
            );
        }

        /// <summary>
        ///     Returns all potentially used hit sound file names (should they be
        ///     in the song folder) for this object without extension.
        /// </summary>
        public IEnumerable<string> GetUsedHitSoundFileNames()
        {
            // If you supply a specific hit sound file to the object, this file will replace all
            // other hit sounds, customs, etc, including the hit normal.
            string? specificHsFileName = null;

            if (filename != null)
            {
                if (filename.Contains("."))
                    specificHsFileName = filename.Substring(
                        0,
                        filename.IndexOf(".", StringComparison.Ordinal)
                    );
                else
                    specificHsFileName = filename;
            }

            if (specificHsFileName != null)
                return new List<string> { specificHsFileName };

            var usedHitSoundFileNames = usedHitSamples
                .Select(sample => sample.GetFileName())
                .OfType<string>()
                .Distinct();

            return usedHitSoundFileNames;
        }

        /// <summary> Returns the end time of the hit object, or the start time if no end time exists. </summary>
        public double GetEndTime() =>
            // regardless of circle/slider/spinner/hold note, finds the end of the object
            (this as Slider)?.EndTime
            ?? (this as Spinner)?.endTime
            ?? (this as HoldNote)?.endTime
            ?? time;

        /// <summary> Returns the length of the hit object, if it has one, otherwise 0. </summary>
        public double GetLength() => GetEndTime() - time;

        /// <summary>
        ///     Returns the name of the object part at the given time, for example "Slider head", "Slider reverse", "Circle"
        ///     or "Spinner tail".
        /// </summary>
        public string GetPartName(double time)
        {
            var edgeType =
                IsClose(this.time, time) ? "head"
                : IsClose(GetEndTime(), time) || IsClose(GetEdgeTimes().Last(), time) ? "tail"
                : GetEdgeTimes().Any(edgeTime => IsClose(edgeTime, time)) ? "reverse"
                : "body";

            return GetObjectType() + (this is not Circle ? " " + edgeType : "");
        }

        /// <summary>
        /// Checks within 2 ms leniency in case of decimals or unsnaps.
        /// </summary>
        private static bool IsClose(double edgeTime, double otherTime) =>
            edgeTime <= otherTime + 2 && edgeTime >= otherTime - 2;

        /// <summary> Returns the name of the object in general, for example "Slider", "Circle", "Hold note", etc. </summary>
        public string GetObjectType() =>
            // Creating a hit object instance rather than circle, slider, etc will prevent polymorphism, so we check the type as well.
            this is Slider
            || type.HasFlag(Types.Slider)
                ? "Slider"
            : this is Circle || type.HasFlag(Types.Circle) ? "Circle"
            : this is Spinner || type.HasFlag(Types.Spinner) ? "Spinner"
            : this is HoldNote || type.HasFlag(Types.ManiaHoldNote) ? "Hold note"
            : "Unknown object";

        public override string ToString() =>
            time + " ms: " + GetObjectType() + " at (" + Position.X + "; " + Position.Y + ")";
    }
}
