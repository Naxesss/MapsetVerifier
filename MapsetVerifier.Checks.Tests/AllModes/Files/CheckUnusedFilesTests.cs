using MapsetVerifier.Checks.AllModes.General.Files;
using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Parser.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.AllModes.Files;

public class CheckUnusedFilesTests
{
    private static OsuBuilder BuildMinimalOsu(
        int countdown = 0,
        Beatmap.Mode mode = Beatmap.Mode.Standard,
        IEnumerable<string>? events = null,
        string? hitObject = null
    ) =>
        new OsuBuilder()
            .Mode(mode)
            .Countdown(countdown)
            .Title("Title")
            .Artist("Artist")
            .Creator("Creator")
            .StackLeniency(0.7f)
            .Events(events ?? [])
            .WithDefaultTiming()
            .HitObjects(hitObject ?? OsuBuilder.DefaultHitObject);

    private const string ExpectedOsbFileName = "Artist - Title (Creator).osb";

    private static void AssertNoUnusedIssues(CheckTestContext context)
    {
        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Empty(issues);
    }

    private static void AssertProblemFor(CheckTestContext context, string filePath)
    {
        var normalizedFilePath = filePath.Replace("\\", "/");
        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Single(issues, issue => issue.level == Issue.Level.Problem);
        Assert.Contains(
            issues,
            issue => issue.message.Replace("\\", "/").Contains(normalizedFilePath)
        );
    }

    [Fact]
    public void LazerOnlySkinFile_EmitsInfoNotProblem()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", "fountain-shoot.wav"]
        );

        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Single(issues, issue => issue.level == Issue.Level.Info);
        Assert.DoesNotContain(issues, issue => issue.level == Issue.Level.Problem);
        Assert.Contains("fountain-shoot.wav", issues[0].message);
    }

    [Fact]
    public void TrulyUnusedFile_EmitsProblem()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", "random-unused.bin"]
        );

        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Single(issues, issue => issue.level == Issue.Level.Problem);
        Assert.DoesNotContain(issues, issue => issue.level == Issue.Level.Info);
    }

    [Fact]
    public void AudioFile_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void ExactStoryboardReferenceInOsu_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(events: ["Sprite,Foreground,Centre,\"SB\\white.png\",320,200"]),
            extraFiles: ["audio.mp3", "SB/white.png"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void ExactStoryboardReferenceInOsb_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", "SB/white.png"],
            extraFileContents:
            [
                (
                    ExpectedOsbFileName,
                    "[Events]\nSprite,Foreground,Centre,\"SB\\white.png\",320,200"
                ),
            ]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void ExtensionlessStoryboardReference_UsesMatchingFile()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(events: ["Sprite,Foreground,Centre,\"SB\\white\",320,200"]),
            extraFiles: ["audio.mp3", "SB/white.png"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void StoryboardReferenceWithDifferentExtension_EmitsProblem()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", "SB/white.png"],
            extraFileContents:
            [
                (
                    ExpectedOsbFileName,
                    string.Join(
                        "\n",
                        "[Events]",
                        "Sprite,Foreground,Centre,\"SB\\white.jpg\",320,200",
                        " L,3175914,1",
                        "  MY,0,0,1000,200,240",
                        "  V,0,0,1000,1,0.75,1,1.8",
                        "  F,0,1000,,0"
                    )
                ),
            ]
        );

        AssertProblemFor(context, "SB/white.png");
    }

    [Fact]
    public void HitObjectCustomSampleFile_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(hitObject: "256,192,1000,1,0,0:0:0:0:custom.wav"),
            extraFiles: ["audio.mp3", "custom.wav"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void GeneratedHitSoundFile_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(hitObject: "256,192,1000,1,2,0:0:1:0:"),
            extraFiles: ["audio.mp3", "soft-hitwhistle.wav"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void ObjectCustomIndex_ReplacesTimingLineIndex()
    {
        // The timing line uses custom index 16, but the only object picks index 3 itself, so the
        // line's hitnormal is never played.
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder()
                .Title("Title")
                .Artist("Artist")
                .Creator("Creator")
                .TimingPoints(TestTimingPoints.Uninherited(0, 500, sampleIndex: 16))
                .HitObjects("256,192,1000,1,0,0:0:3:0:"),
            extraFiles: ["audio.mp3", "soft-hitnormal3.wav", "soft-hitnormal16.wav"]
        );

        AssertProblemFor(context, "soft-hitnormal16.wav");
    }

    [Fact]
    public void CircleOverridingSampleset_DoesNotUseTheTimingLinesSampleset()
    {
        // The timing line is soft with custom index 16, but the only circle picks normal itself.
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder()
                .Title("Title")
                .Artist("Artist")
                .Creator("Creator")
                .TimingPoints(TestTimingPoints.Uninherited(0, 500, sampleIndex: 16))
                .HitObjects("256,192,1000,1,0,1:0:0:0:"),
            extraFiles: ["audio.mp3", "normal-hitnormal16.wav", "soft-hitnormal16.wav"]
        );

        AssertProblemFor(context, "soft-hitnormal16.wav");
    }

    [Fact]
    public void SliderEdgesWithoutSampleset_StillUseTheTimingLinesSampleset()
    {
        // Same as the circle above, except edge samplesets of 0 fall back to the timing line.
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder()
                .Title("Title")
                .Artist("Artist")
                .Creator("Creator")
                .TimingPoints(TestTimingPoints.Uninherited(0, 500, sampleIndex: 16))
                .HitObjects("256,192,1000,2,0,L|396:192,1,140,0|0,0:0|0:0,1:0:0:0:"),
            extraFiles:
            [
                "audio.mp3",
                "soft-hitnormal16.wav",
                "soft-slidertick16.wav",
                "soft-sliderslide16.wav",
            ]
        );

        Assert.DoesNotContain(
            context.RunGeneralCheck<CheckUnusedFiles>(),
            issue => issue.message.Contains("soft-hitnormal16.wav")
        );
    }

    [Fact]
    public void UsedOsbFile_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3"],
            extraFileContents:
            [
                (
                    ExpectedOsbFileName,
                    "[Events]\nSprite,Foreground,Centre,\"SB\\missing.png\",320,200"
                ),
            ]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void EmptyOsbFile_EmitsProblem()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", ExpectedOsbFileName]
        );

        AssertProblemFor(context, ExpectedOsbFileName);
    }

    [Fact]
    public void AnimationFrameFile_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(
                events: ["Animation,Foreground,Centre,\"SB\\frame.png\",320,200,2,100,LoopOnce"]
            ),
            extraFiles: ["audio.mp3", "SB/frame0.png", "SB/frame1.png"]
        );

        AssertNoUnusedIssues(context);
    }

    [Fact]
    public void CountWav_WithCountdown_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(countdown: 1),
            extraFiles: ["audio.mp3", "count.wav"]
        );

        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Empty(issues);
    }

    [Fact]
    public void ApplauseWav_StableSkin_NoUnusedIssue()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(),
            extraFiles: ["audio.mp3", "applause.wav"]
        );

        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Empty(issues);
    }

    [Fact]
    public void LazerSliderMissOnManiaOnlySet_EmitsProblemNotInfo()
    {
        using var context = CheckTestContext.CreateFromOsu(
            BuildMinimalOsu(mode: Beatmap.Mode.Mania),
            extraFiles: ["audio.mp3", "sliderendmiss.png"]
        );

        var issues = context.RunGeneralCheck<CheckUnusedFiles>();

        Assert.Single(issues, issue => issue.level == Issue.Level.Problem);
        Assert.DoesNotContain(issues, issue => issue.level == Issue.Level.Info);
    }

    [Fact]
    public void HitSoundWithAnotherExtension_IsOverridden()
    {
        using var context = CheckTestContext.CreateFromOsuFiles(
            [
                (
                    "test.osu",
                    new OsuBuilder()
                        .TimingPoints(
                            TestTimingPoints.Uninherited(0, 500, sampleSet: 2, sampleIndex: 2)
                        )
                        .HitObjects(TestHitObjects.Circle(1000))
                        .Build()
                ),
            ],
            ["audio.mp3", "soft-hitnormal2.ogg", "soft-hitnormal2.wav"]
        );

        var issue = Assert.Single(context.RunGeneralCheck<CheckUnusedFiles>());

        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains(
            "\"soft-hitnormal2.ogg\", likely due to \"soft-hitnormal2.wav\"",
            issue.message
        );
    }

    [Fact]
    public void HitSoundWithUnsupportedExtension_DoesNotOverride()
    {
        using var context = CheckTestContext.CreateFromOsuFiles(
            [
                (
                    "test.osu",
                    new OsuBuilder()
                        .TimingPoints(TestTimingPoints.Uninherited(0, 500, sampleSet: 1))
                        .HitObjects(TestHitObjects.Circle(1000))
                        .Build()
                ),
            ],
            ["audio.mp3", "normal-hitnormal.wav", "normal-hitnormal.wav2"]
        );

        var issue = Assert.Single(context.RunGeneralCheck<CheckUnusedFiles>());

        Assert.Contains(
            "\"normal-hitnormal.wav2\", likely due to \"normal-hitnormal.wav\"",
            issue.message
        );
    }
}
