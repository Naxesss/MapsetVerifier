using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.HitObjects;
using Xunit;

namespace MapsetVerifier.Parser.Tests.Objects.HitObjects;

/// <summary>
///     Stacks and combo colours come from the game. These make sure every object gets the values of its own
///     counterpart there, also where matching them up is not obvious.
/// </summary>
public class GameOsuObjectsTests
{
    private static int[] Stacks(Beatmap beatmap) =>
        beatmap.HitObjects.OfType<Stackable>().Select(stackable => stackable.stackIndex).ToArray();

    [Theory]
    // At approach rate 5 and the default stack leniency of 0.7, objects up to 840 ms apart stack.
    [InlineData(800, new[] { 1, 0 })]
    [InlineData(900, new[] { 0, 0 })]
    public void Stacks_OnlyWithinTheStackLeniency(int gap, int[] expected)
    {
        var beatmap = TestBeatmap.WithObjects(
            TestBeatmap.Circle(1000, x: 100, y: 100),
            TestBeatmap.Circle(1000 + gap, x: 100, y: 100)
        );

        Assert.Equal(expected, Stacks(beatmap));
    }

    [Fact]
    public void ObjectsAtTheSameTime_EachGetTheirOwnStack()
    {
        var beatmap = TestBeatmap.WithObjects(
            TestBeatmap.Circle(1000, x: 100, y: 100),
            TestBeatmap.Circle(1000, x: 300, y: 300),
            TestBeatmap.Circle(1100, x: 300, y: 300)
        );

        Assert.Equal([0, 1, 0], Stacks(beatmap));
    }

    [Theory]
    // The game moves everything in files before format 5 by 24 ms, and stacks differently before format 6.
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(14)]
    public void OldFileFormats_StackToo(int fileFormat)
    {
        var code = TestBeatmap
            .Code([
                TestBeatmap.Circle(1000, x: 100, y: 100),
                TestBeatmap.Circle(1100, x: 100, y: 100),
            ])
            .Replace("osu file format v14", $"osu file format v{fileFormat}");

        Assert.Equal([1, 0], Stacks(TestBeatmap.Parse(code)));
    }

    [Fact]
    public void StackedPosition_MovesUpAndLeftByTheGamesOffset()
    {
        var beatmap = TestBeatmap.WithObjects(
            TestBeatmap.Circle(1000, x: 100, y: 100),
            TestBeatmap.Circle(1100, x: 100, y: 100)
        );

        // 6.4 times the object scale, which is 0.57 at circle size 4 plus a small rounding allowance of the game's.
        var stacked = beatmap.HitObjects[0].Position;
        Assert.Equal(100 - 3.6495f, stacked.X, 3);
        Assert.Equal(100 - 3.6495f, stacked.Y, 3);
    }

    private static readonly string[] ThreeColours =
    [
        "Combo1 : 255,0,0",
        "Combo2 : 0,255,0",
        "Combo3 : 0,0,255",
    ];

    [Fact]
    public void ComboColour_FirstObjectAfterASpinnerStartsANewOne()
    {
        var beatmap = TestBeatmap.Parse(
            TestBeatmap.Code(
                [
                    TestBeatmap.Circle(1000, type: 5),
                    "256,192,2000,8,0,3000,0:0:0:0:",
                    // Not flagged as a new combo, but still is one.
                    TestBeatmap.Circle(4000),
                ],
                colours: ThreeColours
            )
        );

        Assert.Equal(1, beatmap.GetComboColourIndex(1000));
        Assert.Equal(1, beatmap.GetComboColourIndex(2000));
        Assert.Equal(2, beatmap.GetComboColourIndex(4000));
    }

    [Fact]
    public void ComboColour_BeforeTheFirstObjectIsTheFirstColour()
    {
        var beatmap = TestBeatmap.Parse(
            TestBeatmap.Code([TestBeatmap.Circle(1000, type: 5)], colours: ThreeColours)
        );

        Assert.Equal(0, beatmap.GetComboColourIndex(500));
    }

    [Fact]
    public void ComboColour_WorksInCatch()
    {
        var beatmap = TestBeatmap.Parse(
            TestBeatmap.Code(
                [TestBeatmap.Circle(1000, type: 5), TestBeatmap.Circle(2000, type: 5 + 16)],
                colours: ThreeColours,
                mode: 2
            )
        );

        Assert.Equal(1, beatmap.GetComboColourIndex(1000));
        // One colour skipped on top of the new combo.
        Assert.Equal(0, beatmap.GetComboColourIndex(2000));
    }

    [Fact]
    public void ComboColour_IsAlwaysTheFirstInTaiko()
    {
        var beatmap = TestBeatmap.Parse(
            TestBeatmap.Code(
                [TestBeatmap.Circle(1000, type: 5), TestBeatmap.Circle(2000, type: 5)],
                colours: ThreeColours,
                mode: 1
            )
        );

        Assert.Equal(0, beatmap.GetComboColourIndex(2000));
    }
}
