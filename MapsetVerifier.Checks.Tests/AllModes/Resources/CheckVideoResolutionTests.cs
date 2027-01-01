using MapsetVerifier.Checks.AllModes.General.Resources;
using MapsetVerifier.Framework.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.AllModes.Resources;

public class CheckVideoResolutionTests
{
    [Fact]
    public void MissingVideo_IsAWarning()
    {
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder().Events("Video,0,\"a.mp4\"").WithDefaultTiming().WithDefaultHitObject()
        );

        // Many download without video, so that's expected.
        var issue = Assert.Single(context.RunGeneralCheck<CheckVideoResolution>());

        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("missing", issue.message);
    }

    private static List<Issue> Run(string path, byte[] video)
    {
        using var context = CheckTestContext.CreateFromOsuFiles(
            [
                (
                    "test.osu",
                    new OsuBuilder()
                        .Events($"Video,0,\"{path}\"")
                        .WithDefaultTiming()
                        .WithDefaultHitObject()
                        .Build()
                ),
            ],
            extraBinaryFiles: [(path, video)]
        );

        return context.RunGeneralCheck<CheckVideoResolution>();
    }

    [Theory]
    [InlineData("a.mp4")]
    [InlineData("a.avi")]
    [InlineData("a.flv")]
    public void Mp4_IsCheckedWhateverItsExtension(string path)
    {
        Assert.Empty(Run(path, TestMedia.Mp4("avc1")));

        var issue = Assert.Single(Run(path, TestMedia.Mp4("avc1", width: 1920, height: 1080)));
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("1920", issue.message);
        Assert.Contains("1080", issue.message);
    }

    [Fact]
    public void UnreadableVideo_CouldNotBeChecked()
    {
        Assert.Equal(Issue.Level.Error, Assert.Single(Run("a.avi", [1, 2, 3])).level);
    }

    [Fact]
    public void WithoutVideos_ThereIsNothingToCheck()
    {
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder().WithDefaultTiming().WithDefaultHitObject()
        );

        Assert.Empty(context.RunGeneralCheck<CheckVideoResolution>());
    }
}
