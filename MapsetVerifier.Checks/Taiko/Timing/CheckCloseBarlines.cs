using MapsetVerifier.Checks.Utils;
using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Framework.Objects.Attributes;
using MapsetVerifier.Framework.Objects.Metadata;
using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.TimingLines;
using MapsetVerifier.Parser.Statics;
using MapsetVerifier.RankingCriteria;
using static MapsetVerifier.Checks.Utils.GeneralUtils;

namespace MapsetVerifier.Checks.Taiko.Timing
{
    [Check]
    public class CheckCloseBarlines : BeatmapCheck
    {
        private const string Problem = nameof(Issue.Level.Problem);
        private const string Warning = nameof(Issue.Level.Warning);

        public override CheckMetadata GetMetadata() =>
            new BeatmapCheckMetadata()
            {
                Author = "Hivie",
                Category = "Timing",
                Message = "Close barlines",
                Modes = [Beatmap.Mode.Taiko],
                Documentation = new Dictionary<string, string>()
                {
                    {
                        "Purpose",
                        @"
                    Ensuring that a barline from the previous red line is not within one metronome of the next red line, with a problem when it is within half a metronome."
                    },
                    {
                        "Reasoning",
                        @"
                    Double barlines are visually disruptive and confusing in the representation of a song's downbeat. Incomplete measures before a new red line place a barline close to that red line's barline."
                    },
                },
            };

        public override Dictionary<string, IssueTemplate> GetTemplates() =>
            new()
            {
                {
                    Problem,
                    new IssueTemplate(
                        Issue.Level.Problem,
                        "{0} Barline is very close to the previous barline ({1}).",
                        "timestamp -",
                        "gap"
                    )
                        .WithCause(
                            "Red line is within half a metronome of a downbeat from the previous red line."
                        )
                        .WithRule(RC.Taiko.OmitFirstBarLineFeature)
                },
                {
                    Warning,
                    new IssueTemplate(
                        Issue.Level.Warning,
                        "{0} Barline is close to the previous barline ({1}), ensure this makes sense.",
                        "timestamp -",
                        "gap"
                    )
                        .WithCause(
                            "Red line is within one metronome of a downbeat from the previous red line."
                        )
                        .WithRule(RC.Taiko.OmitFirstBarLineFeature)
                },
            };

        public override IEnumerable<Issue> GetIssues(Beatmap beatmap)
        {
            var redLines = beatmap.TimingLines.OfType<UninheritedLine>().ToList();

            for (int i = 0; i < redLines.Count; i++)
            {
                var current = redLines[i];
                var next = redLines.SafeGetIndex(i + 1);

                if (next == null)
                {
                    continue;
                }

                var barlineGap = current.msPerBeat * current.Meter;
                var previousBarline = TaikoUtils.GetLastBarlineBefore(current, next.Offset);

                // if the next line has an omit, double barlines can't happen
                if (next.OmitsBarLine || previousBarline == null)
                    continue;

                var gap = next.Offset - previousBarline.Value;

                // Truncated BPM values (e.g. 260 BPM stored as 230.769230769231)
                // plus integer red-line offsets routinely land a fraction of a
                // millisecond short of a complete measure. The previous downbeat
                // is then a full measure away, not a close barline.
                if (barlineGap - gap <= Common.MS_EPSILON)
                    continue;

                // osu!stable truncates barline times to whole milliseconds, so a barline a tiny
                // fraction before the red line still shows up as a separate one, 1 ms earlier.
                var visibleGap = (int)next.Offset - (int)previousBarline.Value;

                yield return new Issue(
                    GetTemplate(visibleGap >= 1 && gap <= barlineGap / 2 ? Problem : Warning),
                    beatmap,
                    Timestamp.Get(next.Offset),
                    FormatGap(gap, visibleGap, current.msPerBeat)
                );
            }
        }

        private static string FormatGap(double gap, int visibleGap, double msPerBeat)
        {
            if (gap >= msPerBeat / 16)
                return TimingUtils.FormatClosestBeatSnap(gap, msPerBeat);

            return visibleGap >= 1 ? $"{visibleGap} ms" : "less than 1 ms";
        }
    }
}
