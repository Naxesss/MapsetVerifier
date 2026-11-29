using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Framework.Objects.Attributes;
using MapsetVerifier.Framework.Objects.Metadata;
using MapsetVerifier.Parser.Objects;

namespace MapsetVerifier.Checks.AllModes.Settings
{
    [Check]
    public class CheckSamplesMatchPlaybackRate : BeatmapSetCheck
    {
        public override CheckMetadata GetMetadata() =>
            new BeatmapCheckMetadata
            {
                Category = "Settings",
                Message = "Samples match playback rate enabled.",
                Author = "Greaper",

                Documentation = new Dictionary<string, string>
                {
                    {
                        "Purpose",
                        @"
                        Pointing out difficulties where hit sounds change pitch and speed along with rate-changing mods."
                    },
                    {
                        "Reasoning",
                        @"
                        With ""Samples match playback rate"" enabled, mods like Double Time and Half Time also speed up or slow
                        down the hit sounds, the same way they do the song. Few mappers turn this on on purpose, and it's easy
                        to miss since it can only be heard when playing the difficulty with such a mod. It mainly stands out
                        when only some difficulties of a set have it."
                    },
                },
            };

        public override Dictionary<string, IssueTemplate> GetTemplates() =>
            new()
            {
                {
                    "Inconsistent",
                    new IssueTemplate(
                        Issue.Level.Warning,
                        "Samples match playback rate is enabled, unlike in {0}. Ensure this is intentional.",
                        "difficulties"
                    ).WithCause(
                        "The setting is enabled in this difficulty, but not in other difficulties of the same mode."
                    )
                },
                {
                    "Enabled",
                    new IssueTemplate(
                        Issue.Level.Minor,
                        "Samples match playback rate is enabled. Ensure this is intentional."
                    ).WithCause(
                        "The setting is enabled in this difficulty, and in every other difficulty of the same mode."
                    )
                },
            };

        public override IEnumerable<Issue> GetIssues(BeatmapSet beatmapSet)
        {
            foreach (var beatmap in beatmapSet.Beatmaps)
            {
                if (!beatmap.GeneralSettings.samplesMatchPlaybackRate)
                    continue;

                var without = beatmapSet
                    .Beatmaps.Where(other =>
                        other.GeneralSettings.mode == beatmap.GeneralSettings.mode
                        && !other.GeneralSettings.samplesMatchPlaybackRate
                    )
                    .Select(other => other.MetadataSettings.version)
                    .ToList();

                if (without.Count > 0)
                    yield return new Issue(
                        GetTemplate("Inconsistent"),
                        beatmap,
                        string.Join(", ", without)
                    );
                else
                    yield return new Issue(GetTemplate("Enabled"), beatmap);
            }
        }
    }
}
