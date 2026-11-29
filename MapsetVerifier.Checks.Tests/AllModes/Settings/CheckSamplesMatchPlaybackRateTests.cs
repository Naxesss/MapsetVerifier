using MapsetVerifier.Checks.AllModes.Settings;
using MapsetVerifier.Framework.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.AllModes.Settings;

public class CheckSamplesMatchPlaybackRateTests
{
    private const string Enabled = "SamplesMatchPlaybackRate: 1";

    private static List<Issue> Run(params (string Version, bool Enabled)[] difficulties)
    {
        string Build(string version, bool enabled) =>
            OsuText.General(
                new OsuBuilder()
                    .Version(version)
                    .WithDefaultTiming()
                    .HitObjects(TestHitObjects.Circle(1000))
                    .Build(),
                enabled ? [Enabled] : []
            );

        using var context = CheckTestContext.CreateFromOsuFiles(
            difficulties.Select(d => ($"{d.Version}.osu", Build(d.Version, d.Enabled))).ToArray()
        );

        return context.RunBeatmapSetCheck<CheckSamplesMatchPlaybackRate>();
    }

    [Fact]
    public void Disabled_IsFine()
    {
        Assert.Empty(Run(("A", false), ("B", false)));
    }

    [Fact]
    public void EnabledInOneDifficulty_WarnsThere()
    {
        var issue = Assert.Single(Run(("A", true), ("B", false), ("C", false)));

        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Equal("A", issue.beatmap!.MetadataSettings.version);
        Assert.Contains("unlike in B, C", issue.message);
    }

    [Fact]
    public void EnabledEverywhere_IsMinor()
    {
        var issues = Run(("A", true), ("B", true));

        Assert.Equal(2, issues.Count);
        Assert.All(issues, issue => Assert.Equal(Issue.Level.Minor, issue.level));
    }
}
