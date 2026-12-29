using MapsetVerifier.Checks.Catch.Skinning;
using MapsetVerifier.Checks.Mania.Skinning;
using MapsetVerifier.Checks.Standard.Skinning;
using MapsetVerifier.Checks.Taiko.Skinning;
using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Parser.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.AllModes.Skinning;

/// <summary> Skin sets don't need to be complete when the default skin is forced. </summary>
public class ForcedDefaultSkinTests
{
    private static (string, string) Osu(Beatmap.Mode mode, string version, string? skin) =>
        (
            $"{version}.osu",
            new OsuBuilder()
                .Mode(mode)
                .Version(version)
                .WithDefaultTiming()
                .HitObjects(OsuBuilder.DefaultHitObject, TestHitObjects.Spinner(2000, 3000))
                .Build()
                .Replace("[General]", $"[General]\nSkinPreference:{skin}")
        );

    private static bool IsIncomplete<T>((string, string)[] osuFiles, string element)
        where T : BeatmapSetCheck, new()
    {
        using var context = CheckTestContext.CreateFromOsuFiles(osuFiles, ["audio.mp3", element]);

        return context
            .RunBeatmapSetCheck<T>()
            .Any(issue => issue.message.Contains("only partially skinned"));
    }

    private static bool IsIncomplete(
        Beatmap.Mode mode,
        string element,
        params (string, string)[] osuFiles
    ) =>
        mode switch
        {
            Beatmap.Mode.Taiko => IsIncomplete<CheckSkinningTaiko>(osuFiles, element),
            Beatmap.Mode.Catch => IsIncomplete<CheckSkinningCatch>(osuFiles, element),
            Beatmap.Mode.Mania => IsIncomplete<CheckSkinningMania>(osuFiles, element),
            _ => IsIncomplete<CheckSkinningStandard>(osuFiles, element),
        };

    [Theory]
    [InlineData(Beatmap.Mode.Standard, "cursor.png")]
    [InlineData(Beatmap.Mode.Standard, "spinner-background.png")]
    [InlineData(Beatmap.Mode.Taiko, "taiko-hit0.png")]
    [InlineData(Beatmap.Mode.Catch, "fruit-catcher-fail.png")]
    [InlineData(Beatmap.Mode.Mania, "mania-hit0.png")]
    public void IncompleteSet_IsOnlyFineWhenEveryDifficultyForcesTheDefaultSkin(
        Beatmap.Mode mode,
        string element
    )
    {
        var forced = Osu(mode, "A", "Default");

        Assert.False(IsIncomplete(mode, element, forced, Osu(mode, "B", "Default")));
        Assert.True(IsIncomplete(mode, element, forced, Osu(mode, "B", null)));
        Assert.True(IsIncomplete(mode, element, Osu(mode, "A", "My Skin")));
    }

    [Fact]
    public void OtherModes_DoNotMatter()
    {
        var taiko = Osu(Beatmap.Mode.Taiko, "A", "Default");
        var standard = Osu(Beatmap.Mode.Standard, "B", null);

        Assert.False(IsIncomplete(Beatmap.Mode.Taiko, "taiko-hit0.png", taiko, standard));
        Assert.True(IsIncomplete(Beatmap.Mode.Standard, "cursor.png", taiko, standard));
    }
}
