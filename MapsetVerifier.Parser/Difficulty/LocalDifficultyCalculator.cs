using System.Runtime.CompilerServices;
using osu.Game.Beatmaps;
using osu.Game.IO;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Difficulty;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Taiko;
using Beatmap = MapsetVerifier.Parser.Objects.Beatmap;

namespace MapsetVerifier.Parser.Difficulty;

public class LocalDifficultyCalculator
{
    // osu! replaces a non-cancelable token with its own 10s timeout inside Calculate/CalculateTimed.
    // Pass a cancelable token we never fire so long maps can finish.
    private static readonly CancellationToken UncancelledToken =
        new CancellationTokenSource().Token;

    /// <summary>
    ///     osu! lists the available rulesets once, when it first decodes a beatmap, from the assemblies that are loaded
    ///     by then or that lie next to the program. The published server is a single file, so a ruleset that isn't
    ///     loaded yet would be missing until a restart, leaving its star ratings at 0 or calculated as osu!.
    /// </summary>
    static LocalDifficultyCalculator()
    {
        Type[] rulesets =
        [
            typeof(OsuRuleset),
            typeof(TaikoRuleset),
            typeof(CatchRuleset),
            typeof(ManiaRuleset),
        ];

        foreach (var ruleset in rulesets)
            RuntimeHelpers.RunModuleConstructor(ruleset.Module.ModuleHandle);
    }

    public DifficultyAttributes CalculateAttributes(Beatmap mvBeatmap) =>
        CreateCalculator(mvBeatmap).Calculate(Array.Empty<Mod>(), UncancelledToken);

    public List<TimedDifficultyAttributes> CalculateTimedAttributes(Beatmap mvBeatmap) =>
        CreateCalculator(mvBeatmap).CalculateTimed(Array.Empty<Mod>(), UncancelledToken);

    /// <summary>
    ///     The beatmap as osu! reads it, decoded from the code that was parsed rather than from the
    ///     file at its path: a snapshot's older version has no file of its own on disk.
    /// </summary>
    internal static FlatWorkingBeatmap WorkingBeatmapOf(Beatmap mvBeatmap)
    {
        using var stream = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(mvBeatmap.Code));
        using var reader = new LineBufferedReader(stream);

        return new FlatWorkingBeatmap(
            osu.Game.Beatmaps.Formats.Decoder.GetDecoder<osu.Game.Beatmaps.Beatmap>(reader)
                .Decode(reader)
        );
    }

    private DifficultyCalculator CreateCalculator(Beatmap mvBeatmap)
    {
        var workingBeatmap = WorkingBeatmapOf(mvBeatmap);
        var ruleset = workingBeatmap.BeatmapInfo.Ruleset.CreateInstance();

        return mvBeatmap.GeneralSettings.mode switch
        {
            Beatmap.Mode.Standard => new ExtendedOsuDifficultyCalculator(
                ruleset.RulesetInfo,
                workingBeatmap,
                mvBeatmap
            ),
            Beatmap.Mode.Taiko => new ExtendedTaikoDifficultyCalculator(
                ruleset.RulesetInfo,
                workingBeatmap,
                mvBeatmap
            ),
            Beatmap.Mode.Catch => new ExtendedCatchDifficultyCalculator(
                ruleset.RulesetInfo,
                workingBeatmap,
                mvBeatmap
            ),
            Beatmap.Mode.Mania => new ExtendedManiaDifficultyCalculator(
                ruleset.RulesetInfo,
                workingBeatmap,
                mvBeatmap
            ),
            _ => throw new ArgumentException("Invalid mode"),
        };
    }
}
