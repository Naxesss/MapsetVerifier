using System.Numerics;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Osu.Mods;
using osu.Game.Rulesets.Osu.Objects;

namespace MapsetVerifier.Parser.Objects.HitObjects;

/// <summary> Where the game puts the objects of an osu! beatmap when Hard Rock is applied. </summary>
public static class HardRock
{
    /// <summary>
    ///     Where a circle or slider head sits on the playfield with Hard Rock, stacked and mirrored vertically like the
    ///     game shows it, along with its radius and how long it is visible before it has to be hit.
    /// </summary>
    public readonly record struct Placement(Vector2 Position, float Radius, double ApproachTime);

    /// <summary> Every circle and slider with where the game puts it with Hard Rock. Empty if the game can't read the beatmap. </summary>
    public static Dictionary<HitObject, Placement> GetPlacements(Beatmap beatmap)
    {
        var playable = GameBeatmap.Convert(beatmap, new OsuRuleset(), new OsuModHardRock());

        if (playable == null)
            return [];

        return GameOsuObjects
            .Pair(beatmap, playable, mirrored: true)
            .Where(pair => pair.Ours is Stackable)
            .ToDictionary(
                pair => pair.Ours,
                pair => new Placement(
                    new Vector2(pair.Game.StackedPosition.X, pair.Game.StackedPosition.Y),
                    (float)pair.Game.Radius,
                    pair.Game.TimePreempt
                )
            );
    }
}
