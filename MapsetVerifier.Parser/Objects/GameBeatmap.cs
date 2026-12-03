using MapsetVerifier.Parser.Difficulty;
using osu.Game.Beatmaps;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Mods;
using Serilog;
using GameHitObject = osu.Game.Rulesets.Objects.HitObject;

namespace MapsetVerifier.Parser.Objects;

/// <summary>
///     What osu!lazer itself makes of a beatmap. Use this for anything the game works out rather than reads from the
///     file, such as stacks or where droplets fall, so it stays right when the game changes.
/// </summary>
internal static class GameBeatmap
{
    /// <summary> The beatmap as the given ruleset plays it with the given mods, or null if the game can't read it. </summary>
    public static IBeatmap? Convert(Beatmap beatmap, Ruleset ruleset, params Mod[] mods)
    {
        try
        {
            // osu! gives up after 10 seconds unless it's given a token of our own.
            using var neverCancelled = new CancellationTokenSource();

            return LocalDifficultyCalculator
                .WorkingBeatmapOf(beatmap)
                .GetPlayableBeatmap(ruleset.RulesetInfo, mods, neverCancelled.Token);
        }
        catch (Exception exception)
        {
            Log.Warning(
                exception,
                "The game couldn't read {Beatmap} as {Ruleset}",
                beatmap.MapPath,
                ruleset.Description
            );

            return null;
        }
    }

    /// <summary>
    ///     Pairs each of our objects with the game's object for the same line of the file: the one at the same time
    ///     that <paramref name="isSame" /> accepts. Objects without a counterpart are left out.
    /// </summary>
    public static List<(TOurs Ours, TGame Game)> Pair<TOurs, TGame>(
        Beatmap beatmap,
        IEnumerable<TOurs> ours,
        IEnumerable<TGame> game,
        Func<TOurs, TGame, bool> isSame
    )
        where TOurs : HitObject
        where TGame : GameHitObject
    {
        // The game moves everything in files older than format 5 by 24 ms.
        var offset = beatmap.FileFormatVersion < 5 ? 24 : 0;

        var gameByTime = game.GroupBy(gameObject => gameObject.StartTime - offset)
            .ToDictionary(group => group.Key, group => group.ToList());

        var pairs = new List<(TOurs, TGame)>();

        foreach (var ourObject in ours)
        {
            if (!gameByTime.TryGetValue(ourObject.time, out var candidates))
                continue;

            var index = candidates.FindIndex(gameObject => isSame(ourObject, gameObject));

            if (index < 0)
                continue;

            pairs.Add((ourObject, candidates[index]));
            candidates.RemoveAt(index);
        }

        return pairs;
    }
}
