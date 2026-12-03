using osu.Game.Beatmaps;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Catch.Beatmaps;
using osu.Game.Rulesets.Catch.UI;
using Serilog;
using CatchHitObject = osu.Game.Rulesets.Catch.Objects.CatchHitObject;
using LazerBananaShower = osu.Game.Rulesets.Catch.Objects.BananaShower;
using LazerDroplet = osu.Game.Rulesets.Catch.Objects.Droplet;
using LazerFruit = osu.Game.Rulesets.Catch.Objects.Fruit;
using LazerJuiceStream = osu.Game.Rulesets.Catch.Objects.JuiceStream;
using LazerPalpable = osu.Game.Rulesets.Catch.Objects.PalpableCatchHitObject;
using LazerTinyDroplet = osu.Game.Rulesets.Catch.Objects.TinyDroplet;

namespace MapsetVerifier.Parser.Objects.HitObjects.Catch;

/// <summary>
///     Takes what the game makes of a catch beatmap from osu!lazer itself: where every fruit and droplet of a
///     slider falls, and which movements are hyperdashes. Nothing here works these out on its own, so it stays
///     right when the game changes.
/// </summary>
internal static class GameCatchObjects
{
    /// <summary>
    ///     Adds the parts of every slider and sets <see cref="ICatchHitObject.DistanceToHyper" /> on every object.
    ///     Leaves sliders without parts if the game can't read the beatmap.
    /// </summary>
    public static void Apply(List<ICatchHitObject> objects, Beatmap beatmap)
    {
        var playable = GameBeatmap.Convert(beatmap, new CatchRuleset());

        if (playable == null)
            return;

        var pairs = GameBeatmap.Pair(
            beatmap,
            objects.OfType<HitObject>(),
            playable.HitObjects,
            (ours, game) =>
                (ours, game) switch
                {

                    (Fruit, LazerFruit)
                    or
                    (JuiceStream, LazerJuiceStream)
                    or (Bananas, LazerBananaShower) =>
                    // The game cuts positions down to whole pixels.
                    ours is Bananas
                        || Math.Abs((int)ours.Position.X - ((CatchHitObject)game).OriginalX) < 1,
                    _ => false,
                }
        );

        if (pairs.Count != objects.Count)
            Log.Warning(
                "Only {Paired} of {Count} objects in {Beatmap} could be matched to the game's, so some slider parts and hyperdashes are missing",
                pairs.Count,
                objects.Count,
                beatmap.MapPath
            );

        var ours = new Dictionary<LazerPalpable, ICatchHitObject>();

        foreach (var pair in pairs)
        {
            ((HitObject)pair.Ours).GameComboIndex = (
                (CatchHitObject)pair.Game
            ).ComboIndexWithOffsets;

            switch (pair)
            {
                case (Fruit fruit, LazerFruit gameFruit):
                    ours[gameFruit] = fruit;
                    break;

                case (JuiceStream juiceStream, LazerJuiceStream gameJuiceStream):
                    AddParts(juiceStream, gameJuiceStream, ours);
                    break;
            }
        }

        SetDistancesToHyper(playable, ours);
    }

    /// <summary>
    ///     The first fruit of a slider is its head, the last its tail, and any in between are repeats. Tiny droplets
    ///     are left out, as they take no part in movement.
    /// </summary>
    private static void AddParts(
        JuiceStream juiceStream,
        LazerJuiceStream gameJuiceStream,
        Dictionary<LazerPalpable, ICatchHitObject> ours
    )
    {
        var nested = gameJuiceStream
            .NestedHitObjects.OfType<LazerPalpable>()
            .Where(part => part is not LazerTinyDroplet)
            .ToList();
        var fruits = nested.OfType<LazerFruit>().ToList();

        foreach (var part in nested)
        {
            if (part == fruits[0])
            {
                ours[part] = juiceStream;
                continue;
            }

            var kind =
                part is LazerDroplet ? JuiceStream.JuiceStreamPart.PartKind.Drop
                : part == fruits[^1] ? JuiceStream.JuiceStreamPart.PartKind.Tail
                : JuiceStream.JuiceStreamPart.PartKind.Repeat;

            ours[part] = juiceStream.AddPart(part.StartTime, part.EffectiveX, kind);
        }

        juiceStream.Parts.Sort((a, b) => a.Time.CompareTo(b.Time));
    }

    /// <summary>
    ///     The game keeps how much room was left for movements that aren't hyperdashes, but only a yes for those
    ///     that are. How far a hyperdash goes past that point is worked out the way the game decides on it, carrying
    ///     over the room left by the movement before in the same direction.
    /// </summary>
    private static void SetDistancesToHyper(
        IBeatmap playable,
        Dictionary<LazerPalpable, ICatchHitObject> ours
    )
    {
        var palpable = CatchBeatmap
            .GetPalpableObjects(playable.HitObjects)
            .Where(h => h is LazerFruit || (h is LazerDroplet && h is not LazerTinyDroplet))
            .ToList();

        // The full catcher width, a quirk from osu-stable which only hyperdashes use.
        var halfCatcherWidth =
            Catcher.CalculateCatchWidth(playable.Difficulty) / 2 / Catcher.ALLOWED_CATCH_RANGE;

        var lastDirection = 0;
        double lastExcess = halfCatcherWidth;

        for (var i = 0; i < palpable.Count - 1; i++)
        {
            var (current, next) = (palpable[i], palpable[i + 1]);
            var direction = next.EffectiveX > current.EffectiveX ? 1 : -1;
            float distanceToHyper;

            if (current.HyperDash)
            {
                double timeToNext = (int)next.StartTime - (int)current.StartTime - 1000f / 60f / 4;
                var distanceToNext =
                    Math.Abs(next.EffectiveX - current.EffectiveX)
                    - (lastDirection == direction ? lastExcess : halfCatcherWidth);

                distanceToHyper = (float)(timeToNext * Catcher.BASE_DASH_SPEED - distanceToNext);
                lastExcess = halfCatcherWidth;
            }
            else
            {
                distanceToHyper = current.DistanceToHyperDash;
                lastExcess = Math.Clamp(distanceToHyper, 0, halfCatcherWidth);
            }

            lastDirection = direction;

            if (ours.TryGetValue(current, out var ourObject))
                ourObject.DistanceToHyper = distanceToHyper;
        }
    }
}
