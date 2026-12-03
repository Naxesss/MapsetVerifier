using osu.Game.Beatmaps;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Osu.Objects;
using osu.Game.Rulesets.Osu.UI;
using Serilog;
using GameSlider = osu.Game.Rulesets.Osu.Objects.Slider;
using GameSpinner = osu.Game.Rulesets.Osu.Objects.Spinner;

namespace MapsetVerifier.Parser.Objects.HitObjects;

/// <summary>
///     Takes the stacks and combo colours of an osu! beatmap from the game itself, see <see cref="GameBeatmap" />.
/// </summary>
internal static class GameOsuObjects
{
    /// <summary>
    ///     Sets <see cref="Stackable.stackIndex" /> and <see cref="HitObject.GameComboIndex" /> on every object. Leaves
    ///     them unstacked and without combo colours if the game can't read the beatmap.
    /// </summary>
    public static void Apply(Beatmap beatmap)
    {
        var playable = GameBeatmap.Convert(beatmap, new OsuRuleset());

        if (playable == null)
            return;

        var pairs = Pair(beatmap, playable);

        if (pairs.Count != beatmap.HitObjects.Count)
            Log.Warning(
                "Only {Paired} of {Count} objects in {Beatmap} could be matched to the game's, the rest are left unstacked and without combo colour",
                pairs.Count,
                beatmap.HitObjects.Count,
                beatmap.MapPath
            );

        foreach (var (ours, game) in pairs)
        {
            ours.GameComboIndex = game.ComboIndexWithOffsets;

            if (ours is Stackable stackable)
                stackable.stackIndex = game.StackHeight;
        }
    }

    /// <summary>
    ///     Pairs every object with the game's object for it. Hard Rock mirrors the playfield vertically, which
    ///     <paramref name="mirrored" /> accounts for.
    /// </summary>
    internal static List<(HitObject Ours, OsuHitObject Game)> Pair(
        Beatmap beatmap,
        IBeatmap playable,
        bool mirrored = false
    ) =>
        GameBeatmap.Pair(
            beatmap,
            beatmap.HitObjects,
            playable.HitObjects.OfType<OsuHitObject>(),
            (ours, game) =>
                (ours, game) switch
                {
                    (Spinner, GameSpinner) => true,
                    (Slider slider, GameSlider) => IsAt(slider, game, mirrored),
                    (Circle circle, HitCircle) => IsAt(circle, game, mirrored),
                    _ => false,
                }
        );

    // The game cuts positions down to whole pixels.
    private static bool IsAt(Stackable ours, OsuHitObject game, bool mirrored)
    {
        var y = (int)ours.UnstackedPosition.Y;

        return Math.Abs((int)ours.UnstackedPosition.X - game.Position.X) < 1
            && Math.Abs((mirrored ? OsuPlayfield.BASE_SIZE.Y - y : y) - game.Position.Y) < 1;
    }
}
