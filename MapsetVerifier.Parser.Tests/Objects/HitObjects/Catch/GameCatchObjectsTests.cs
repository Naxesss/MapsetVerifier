using MapsetVerifier.Parser.Objects.HitObjects.Catch;
using Xunit;
using static MapsetVerifier.Parser.Objects.HitObjects.Catch.JuiceStream.JuiceStreamPart.PartKind;

namespace MapsetVerifier.Parser.Tests.Objects.HitObjects.Catch;

/// <summary> Slider parts and hyperdashes come from the game; these check what is made of them. </summary>
public class GameCatchObjectsTests
{
    [Fact]
    public void SliderParts_AreDropsRepeatsAndATail()
    {
        // 300 px at 140 px a beat, with a tick every beat: two drops in each of the three spans.
        var beatmap = CatchTestBeatmap.Create(4, "100,192,1000,2,0,L|400:192,3,300");

        var juiceStream = Assert.IsType<JuiceStream>(beatmap.HitObjects.Single());

        Assert.Equal(
            [Drop, Drop, Repeat, Drop, Drop, Repeat, Drop, Drop, Tail],
            juiceStream.Parts.Select(part => part.Kind)
        );
        Assert.Equal(juiceStream.Parts.OrderBy(part => part.Time), juiceStream.Parts);
    }

    [Fact]
    public void SliderParts_FallWhereThePathIs()
    {
        var beatmap = CatchTestBeatmap.Create(4, "100,192,1000,2,0,L|400:192,3,300");

        var juiceStream = (JuiceStream)beatmap.HitObjects.Single();
        var nodes = juiceStream.Parts.Where(part => part.Kind is not Drop).ToList();

        // Back and forth between the ends, the drops 140 px apart along the way.
        Assert.Equal([400f, 100f, 400f], nodes.Select(part => part.Position.X));
        Assert.Equal([240f, 380f], juiceStream.Parts.Take(2).Select(part => part.Position.X));
    }

    [Fact]
    public void Hyperdash_KeepsHowFarItGoesPastTheLimit()
    {
        var beatmap = CatchTestBeatmap.Create(
            4,
            CatchTestBeatmap.Circle(1000, 0),
            CatchTestBeatmap.Circle(1200, 512)
        );

        var first = (ICatchHitObject)beatmap.HitObjects[0];

        // 195.83 ms to cover 512 px less half the full catcher width of 60.85 px.
        Assert.Equal(CatchMovementType.Hyperdash, first.MovementType);
        Assert.Equal(-255.32f, first.DistanceToHyper, 2);
    }

    [Fact]
    public void NoHyperdash_KeepsHowMuchRoomWasLeft()
    {
        var beatmap = CatchTestBeatmap.Create(
            4,
            CatchTestBeatmap.Circle(1000, 100),
            CatchTestBeatmap.Circle(1500, 300)
        );

        var first = (ICatchHitObject)beatmap.HitObjects[0];

        // 495.83 ms to cover 200 px less 60.85 px.
        Assert.Equal(356.68f, first.DistanceToHyper, 2);
        Assert.Equal(
            float.PositiveInfinity,
            ((ICatchHitObject)beatmap.HitObjects[1]).DistanceToHyper
        );
    }
}
