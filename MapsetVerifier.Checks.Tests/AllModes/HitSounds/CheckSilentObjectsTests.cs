using MapsetVerifier.Checks.AllModes.HitSounds;
using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Parser.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.AllModes.HitSounds;

public class CheckSilentObjectsTests
{
    private const string Circle = "256,192,1000,1,0,0:0:0:0:";
    private const string WhistleCircle = "256,192,1000,1,2,0:0:0:0:";

    private static readonly byte[] Silent = TestMedia.Wave(100, TestMedia.Level(0));
    private static readonly byte[] Blank = TestMedia.Wave(0, TestMedia.Level(0));
    private static readonly byte[] Audible = TestMedia.Wave(100, TestMedia.Level(0.5));

    private static string Map(
        string version,
        Beatmap.Mode mode,
        int volume,
        int index,
        params string[] hitObjects
    ) =>
        new OsuBuilder()
            .Mode(mode)
            .Version(version)
            .TimingPoints($"0,500,4,2,{index},{volume},1,0")
            .HitObjects(hitObjects)
            .Build();

    private static List<Issue> Run(string[] maps, params (string, byte[])[] files)
    {
        using var context = CheckTestContext.CreateFromOsuFiles(
            maps.Select((map, i) => ($"{i}.osu", map)),
            extraBinaryFiles: files
        );

        return context.RunGeneralCheck<CheckSilentObjects>();
    }

    private static List<Issue> Run(string hitObject, params (string, byte[])[] files) =>
        Run([Map("Hard", Beatmap.Mode.Standard, 80, 2, hitObject)], files);

    [Fact]
    public void OnlySilentSample_IsAWarning()
    {
        var issue = Assert.Single(Run(Circle, ("soft-hitnormal2.wav", Silent)));

        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Null(issue.beatmap);
        Assert.StartsWith(
            "\"soft-hitnormal2.wav\" is silent, make sure this is intended.",
            issue.message
        );
        Assert.Contains("1 object in", issue.message);
        Assert.Contains("00:01:000", issue.message);
        Assert.Contains("Hard", issue.message);
    }

    [Fact]
    public void OfficialBlankFile_IsAWarning() =>
        Assert.Single(Run(Circle, ("soft-hitnormal2.wav", Blank)));

    [Fact]
    public void AudibleOrEmptyFile_IsFine()
    {
        Assert.Empty(Run(Circle, ("soft-hitnormal2.wav", Audible)));
        Assert.Empty(Run(Circle, ("soft-hitnormal2.wav", [])));
    }

    [Fact]
    public void AudibleAddition_IsFine()
    {
        Assert.Empty(
            Run(WhistleCircle, ("soft-hitnormal2.wav", Silent), ("soft-hitwhistle2.wav", Audible))
        );
        // Falls back to the skin of the player.
        Assert.Empty(Run(WhistleCircle, ("soft-hitnormal2.wav", Silent)));
    }

    [Fact]
    public void SilentAddition_ReportsBothSamples() =>
        Assert.Equal(
            2,
            Run(
                WhistleCircle,
                ("soft-hitnormal2.wav", Silent),
                ("soft-hitwhistle2.wav", Blank)
            ).Count
        );

    [Fact]
    public void CustomIndexZero_UsesTheSkin() =>
        Assert.Empty(
            Run(
                [
                    Map("Easy", Beatmap.Mode.Standard, 80, 0, Circle),
                    Map("Hard", Beatmap.Mode.Standard, 80, 1, WhistleCircle),
                ],
                ("soft-hitnormal.wav", Silent)
            )
        );

    [Fact]
    public void LowVolume_IsLeftToAnotherCheck()
    {
        Assert.Empty(
            Run(
                [Map("Hard", Beatmap.Mode.Standard, 10, 2, Circle)],
                ("soft-hitnormal2.wav", Silent)
            )
        );
        Assert.Single(
            Run(
                [Map("Hard", Beatmap.Mode.Standard, 11, 2, Circle)],
                ("soft-hitnormal2.wav", Silent)
            )
        );
    }

    [Fact]
    public void SeveralDifficulties_GiveASingleIssue()
    {
        var later = Circle.Replace("1000", "2000");
        var issue = Assert.Single(
            Run(
                [
                    Map("Hard", Beatmap.Mode.Standard, 80, 2, Circle, later),
                    Map("Rain", Beatmap.Mode.Catch, 80, 2, Circle),
                ],
                ("soft-hitnormal2.wav", Silent)
            )
        );

        Assert.Contains("2 objects in", issue.message);
        Assert.Contains("1 object in", issue.message);
    }

    [Theory]
    // Head and tail audible (whistle), reverse silent.
    [InlineData("256,192,1000,2,0,L|396:192,2,140,2|0|2,0:0|0:0|0:0,0:0:0:0:", 1)]
    // Only the tail is silent.
    [InlineData("256,192,1000,2,0,L|396:192,2,140,2|2|0,0:0|0:0|0:0,0:0:0:0:", 0)]
    public void Slider_ReportsReversesButNotTails(string slider, int expected) =>
        Assert.Equal(expected, Run(slider, ("soft-hitnormal2.wav", Silent)).Count);

    [Fact]
    public void Message_DependsOnWhatIsMuted()
    {
        const string reverse = "256,192,2000,2,0,L|396:192,2,140,2|0|2,0:0|0:0|0:0,0:0:0:0:";
        const string clicked = "no feedback when clicking";
        const string reversed = "on the reverses of 1 slider in";
        (string, byte[]) file = ("soft-hitnormal2.wav", Silent);

        var onlyClicked = Assert.Single(Run(Circle, file)).message;
        Assert.Contains(clicked, onlyClicked);
        Assert.DoesNotContain("reverses", onlyClicked);

        var onlyReverse = Assert.Single(Run(reverse, file)).message;
        Assert.Contains(reversed, onlyReverse);
        Assert.Contains("no distinct sound", onlyReverse);
        Assert.DoesNotContain(clicked, onlyReverse);

        var both = Assert
            .Single(Run([Map("Hard", Beatmap.Mode.Standard, 80, 2, Circle, reverse)], file))
            .message;
        Assert.Contains(clicked, both);
        Assert.Contains(reversed, both);
    }

    [Fact]
    public void FileOnTheObject_ReplacesEverything()
    {
        const string note = "256,192,1000,1,2,0:0:0:0:key.wav";
        string[] maps = [Map("4K", Beatmap.Mode.Mania, 80, 2, note)];

        Assert.Contains("key.wav", Assert.Single(Run(maps, ("key.wav", Silent))).message);
        Assert.Empty(Run(maps, ("key.wav", Audible), ("soft-hitnormal2.wav", Silent)));
    }

    [Theory]
    [InlineData(0, "taiko-soft-hitnormal2.wav", 1)]
    [InlineData(0, "taiko-soft-hitclap2.wav", 0)]
    [InlineData(8, "taiko-soft-hitclap2.wav", 1)]
    // The finish of a big note is still heard.
    [InlineData(4, "taiko-soft-hitnormal2.wav", 0)]
    public void Taiko_GoesByColour(int hitSound, string file, int expected) =>
        Assert.Equal(
            expected,
            Run(
                [Map("Oni", Beatmap.Mode.Taiko, 80, 2, $"256,192,1000,1,{hitSound},0:0:0:0:")],
                (file, Silent)
            ).Count
        );
}
