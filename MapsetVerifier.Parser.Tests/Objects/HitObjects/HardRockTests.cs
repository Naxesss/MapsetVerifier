using MapsetVerifier.Parser.Objects.HitObjects;
using Xunit;

namespace MapsetVerifier.Parser.Tests.Objects.HitObjects;

public class HardRockTests
{
    [Fact]
    public void Placement_IsMirroredVertically()
    {
        var beatmap = TestBeatmap.WithObjects(TestBeatmap.Circle(1000, x: 100, y: 100));

        var placement = HardRock.GetPlacements(beatmap)[beatmap.HitObjects[0]];

        Assert.Equal(100, placement.Position.X);
        Assert.Equal(384 - 100, placement.Position.Y);
    }

    [Fact]
    public void Placement_UsesTheHardRockCircleSizeAndApproachRate()
    {
        var beatmap = TestBeatmap.WithObjects(TestBeatmap.Circle(1000));

        var placement = HardRock.GetPlacements(beatmap)[beatmap.HitObjects[0]];

        // Circle size 4 becomes 5.2, approach rate 5 becomes 7.
        Assert.Equal(31.117f, placement.Radius, 2);
        Assert.Equal(900, placement.ApproachTime, 3);
    }

    [Fact]
    public void Stacks_UseTheShorterHardRockStackTime()
    {
        // 700 ms apart stacks with the 840 ms of approach rate 5, but not with the 630 ms of approach rate 7.
        var beatmap = TestBeatmap.WithObjects(
            TestBeatmap.Circle(1000, x: 100, y: 100),
            TestBeatmap.Circle(1700, x: 100, y: 100)
        );

        var placements = HardRock.GetPlacements(beatmap);

        Assert.Equal(1, ((Stackable)beatmap.HitObjects[0]).stackIndex);
        Assert.Equal(
            placements[beatmap.HitObjects[0]].Position,
            placements[beatmap.HitObjects[1]].Position
        );
    }

    [Fact]
    public void Spinners_HaveNoPlacement()
    {
        var beatmap = TestBeatmap.WithObjects(
            TestBeatmap.Circle(1000),
            "256,192,2000,8,0,3000,0:0:0:0:"
        );

        Assert.Equal([beatmap.HitObjects[0]], HardRock.GetPlacements(beatmap).Keys);
    }
}
