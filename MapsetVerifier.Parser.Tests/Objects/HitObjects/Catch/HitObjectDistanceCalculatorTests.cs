using MapsetVerifier.Parser.Objects.HitObjects.Catch;
using Xunit;

namespace MapsetVerifier.Parser.Tests.Objects.HitObjects.Catch;

/// <summary>
/// A movement is a dash when it cannot be played while only walking. That is measured two ways and
/// the stricter one decides: per movement, and across the pattern to catch spacing that drifts away
/// faster than walking can keep up with.
///
/// All numbers below assume CS 4, where the catcher catches fruit within 48.68px of its middle.
/// Every movement additionally gains 0.5px per millisecond of walking, minus the quarter frame of
/// grace (4.17ms) the game subtracts from the time between objects. Hyperdashes are left exactly as
/// the game calculates them and use its own wider 60.85px window instead.
///
/// Where these thresholds belong is settled by <see cref="BookmarkedDashTests"/>, which measures the
/// calculator against real difficulties where the mapper marked every dash.
/// </summary>
public class HitObjectDistanceCalculatorTests
{
    /// <summary>
    /// The same x-distance is a walk, a dash or a hyperdash purely depending on the snapping used.
    /// At 130px: 1/2 (250ms) allows 171px walking, 1/4 (125ms) allows 109px walking but 181px
    /// dashing, and 1/8 (62ms) only allows 118px even when dashing.
    /// </summary>
    [Theory]
    [InlineData(250, CatchMovementType.Walk)]
    [InlineData(125, CatchMovementType.Dash)]
    [InlineData(62, CatchMovementType.Hyperdash)]
    public void SameDistanceChangesMovementTypeWithSnapping(
        int timeBetween,
        CatchMovementType expected
    )
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 100),
            CatchTestBeatmap.Circle(1000 + timeBetween, 230)
        );

        Assert.Equal(expected, objects[0].MovementType);
    }

    [Theory]
    // 250ms allows 171.6px of walking and 306.68px of dashing.
    [InlineData(250, 150, CatchMovementType.Walk)]
    [InlineData(250, 200, CatchMovementType.Dash)]
    [InlineData(250, 320, CatchMovementType.Hyperdash)]
    // 125ms allows 109.1px of walking and 181.68px of dashing.
    [InlineData(125, 100, CatchMovementType.Walk)]
    [InlineData(125, 150, CatchMovementType.Dash)]
    [InlineData(125, 200, CatchMovementType.Hyperdash)]
    // 30ms allows 61.6px of walking and 86.68px of dashing.
    [InlineData(30, 55, CatchMovementType.Walk)]
    [InlineData(30, 70, CatchMovementType.Dash)]
    [InlineData(30, 95, CatchMovementType.Hyperdash)]
    public void ClassifiesMovementAroundWalkAndDashThresholds(
        int timeBetween,
        int distance,
        CatchMovementType expected
    )
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1000 + timeBetween, 50 + distance)
        );

        Assert.Equal(expected, objects[0].MovementType);
    }

    /// <summary>
    /// There is no margin around the boundary. Real maps were checked with one, and it only ever
    /// swallowed movements the mapper had marked as dashes without preventing a single wrong one.
    /// At 250ms the catcher covers exactly 171.6px while walking.
    /// </summary>
    [Theory]
    [InlineData(171, CatchMovementType.Walk)]
    [InlineData(172, CatchMovementType.Dash)]
    public void TheWalkingRangeBoundaryIsExact(int distance, CatchMovementType expected)
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 50 + distance)
        );

        Assert.Equal(expected, objects[0].MovementType);
    }

    /// <summary>
    /// A zigzag that creeps sideways drifts faster than walking speed even though every individual
    /// movement stays well inside the walking range, so only following the pattern as a whole
    /// reveals that the catcher cannot keep up.
    /// </summary>
    [Fact]
    public void SlowlyDriftingZigzagRequiresADash()
    {
        // Alternating +54 / -6 steps every 30ms, so 246px of net drift over 270ms. That is
        // 0.91px per millisecond, far beyond the 0.5px per millisecond the catcher can walk,
        // while no single step comes near the 61.6px a 30ms movement may cover.
        int[] positions = [50, 104, 98, 152, 146, 200, 194, 248, 242, 296];
        var objects = CalculateFor(
            positions.Select((x, index) => CatchTestBeatmap.Circle(1000 + index * 30, x)).ToArray()
        );

        Assert.Contains(objects, o => o.MovementType == CatchMovementType.Dash);
        Assert.DoesNotContain(objects, o => o.MovementType == CatchMovementType.Hyperdash);
    }

    /// <summary>
    /// Once the player dashes the pattern continues from wherever dashing could reach, rather than
    /// from the walking range that just ran out.
    /// </summary>
    [Fact]
    public void MovementAfterADashCanBeAWalkAgain()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 300),
            CatchTestBeatmap.Circle(1500, 400)
        );

        Assert.Equal(CatchMovementType.Dash, objects[0].MovementType);
        Assert.Equal(CatchMovementType.Walk, objects[1].MovementType);
    }

    [Fact]
    public void LastObjectHasNoMovement()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 400)
        );

        var last = objects[^1];
        Assert.Equal(CatchMovementType.Walk, last.MovementType);
        Assert.Equal(CatchNoteDirection.None, last.NoteDirection);
        Assert.Equal(float.PositiveInfinity, last.DistanceToHyper);
        Assert.Equal(float.PositiveInfinity, last.DistanceToDash);
    }

    [Fact]
    public void SpinnersNeverProduceADash()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Spinner(1250, 1750),
            CatchTestBeatmap.Circle(2000, 500)
        );

        // Both the movement into and out of the spinner are ignored.
        Assert.Equal(CatchMovementType.Walk, objects[0].MovementType);
        Assert.Equal(float.PositiveInfinity, objects[0].DistanceToDash);
        Assert.Equal(CatchMovementType.Walk, objects[1].MovementType);
        Assert.Equal(float.PositiveInfinity, objects[1].DistanceToDash);
    }

    /// <summary>
    /// A dash is always beyond the walking range but never beyond the dashing range.
    /// </summary>
    [Fact]
    public void DistanceToDashIsNegativeOnlyWhenDashingIsRequired()
    {
        var walk = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 200)
        )[0];
        var dash = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 300)
        )[0];
        var hyper = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            CatchTestBeatmap.Circle(1250, 450)
        )[0];

        Assert.True(walk.DistanceToDash > 0);
        Assert.True(walk.DistanceToHyper > 0);

        Assert.True(dash.DistanceToDash < 0);
        Assert.True(dash.DistanceToHyper > 0);

        Assert.True(hyper.DistanceToDash < 0);
        Assert.True(hyper.DistanceToHyper < 0);
    }

    /// <summary>
    /// Slider parts can land on fractional times, but the game truncates times to whole milliseconds
    /// before deciding on a hyperdash. Kept as raw 62.9ms this 119px jump would miss the hyperdash by
    /// less than a pixel, while the game sees 62ms and makes it one.
    /// </summary>
    [Fact]
    public void HyperdashUsesTruncatedTimes()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 50),
            "169,192,1062.9,1,0,0:0:0:0:"
        );

        Assert.Equal(CatchMovementType.Hyperdash, objects[0].MovementType);
    }

    /// <summary>
    /// Drops have to sit exactly where the game puts them, as a few pixels decide on a hyperdash. This
    /// slider is made of straight pieces joined by red anchors, so every drop can be worked out by hand.
    /// </summary>
    [Theory]
    [InlineData(1, 156.03f)]
    [InlineData(4, 441.07f)]
    [InlineData(7, 72.99f)]
    [InlineData(10, 19.0f)]
    public void DropsFollowTheExactPath(int drop, float expectedX)
    {
        var objects = CalculateFor(
            "36,352,1000,6,0,B|479:86|479:86|35:330|35:330|20:34|20:34|18:194,1,1474.875"
        );

        var drops = objects
            .OfType<JuiceStream.JuiceStreamPart>()
            .Where(part => part.Kind == JuiceStream.JuiceStreamPart.PartKind.Drop)
            .ToList();

        Assert.Equal(expectedX, drops[drop - 1].Position.X, 0.05f);
    }

    /// <summary>
    /// The game only remembers whether the last movement went right, so standing still counts as
    /// going left. Standing still briefly after nearly running out of catcher to the left keeps
    /// what little was left over, while the same pattern to the right gets the full width back.
    /// </summary>
    [Fact]
    public void StandingStill_CountsAsGoingLeftForHyperdashes()
    {
        // 156 px in 100 ms leaves 0.68 px of catcher, 62 ms of standing still grows that to
        // 58.51 px rather than the full 60.85 px, which a 155 px jump in 100 ms then exceeds.
        var left = CalculateFor(
            CatchTestBeatmap.Circle(1000, 400),
            CatchTestBeatmap.Circle(1100, 244),
            CatchTestBeatmap.Circle(1162, 244),
            CatchTestBeatmap.Circle(1262, 89)
        );
        var right = CalculateFor(
            CatchTestBeatmap.Circle(1000, 112),
            CatchTestBeatmap.Circle(1100, 268),
            CatchTestBeatmap.Circle(1162, 268),
            CatchTestBeatmap.Circle(1262, 423)
        );

        Assert.Equal(CatchMovementType.Hyperdash, left[2].MovementType);
        Assert.NotEqual(CatchMovementType.Hyperdash, right[2].MovementType);
    }

    /// <summary>
    /// Spinners take no part in hyperdashes: the game looks straight past the bananas to the next
    /// fruit, so a jump across a short spinner can still be a hyperdash.
    /// </summary>
    [Fact]
    public void HyperdashesGoStraightOverSpinners()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 0),
            CatchTestBeatmap.Spinner(1020, 1040),
            CatchTestBeatmap.Circle(1062, 300)
        );

        Assert.Equal(CatchMovementType.Hyperdash, objects[0].MovementType);
        Assert.Equal(CatchMovementType.Walk, objects[1].MovementType);
    }

    /// <summary>
    /// A slider part can land after an object that starts later than its slider. Movements follow
    /// the order things are caught in, so the fruit at 1500 comes before the tail at 1500.5.
    /// </summary>
    [Fact]
    public void SliderPartsAreOrderedAmongOtherObjects()
    {
        var objects = CalculateFor(
            "100,192,1000,2,0,L|200:192,1,140.14",
            CatchTestBeatmap.Circle(1500, 300)
        );

        var order = objects
            .Where(o => o is not Bananas)
            .OrderBy(o => o.Time)
            .Select(o => o.GetNoteTypeName())
            .ToList();
        var fruit = objects.First(o => o.GetNoteTypeName() == "Fruit");
        var tail = objects.First(o => o.GetNoteTypeName() == "Slider tail");

        Assert.Equal(["Slider head", "Fruit", "Slider tail"], order);
        // The fruit moves on to the tail, rather than the tail to the fruit.
        Assert.Equal(CatchNoteDirection.Left, fruit.NoteDirection);
        Assert.True(float.IsPositiveInfinity(tail.DistanceToHyper));
    }

    private static List<ICatchHitObject> CalculateFor(params string[] hitObjects) =>
        CatchTestBeatmap.Create(circleSize: 4, hitObjects).GetCatchHitObjects(true);

    /// <summary> After a dash, the catcher is only as far as dashing took it, which the next walk starts from. </summary>
    [Fact]
    public void WalkAfterALongDash_StartsWhereTheDashCouldReach()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 400),
            CatchTestBeatmap.Circle(1125, 225),
            CatchTestBeatmap.Circle(1250, 125)
        );

        Assert.Equal(CatchMovementType.Dash, objects[0].MovementType);
        // 48.68 px of catcher and 60.42 px of walking for 100 px, if the dash had made it there.
        // It ends up at 400 - 48.68 - 120.83 at best though, 5.49 px short of doing so.
        Assert.Equal(3.6f, objects[1].DistanceToDash, 0.1f);
    }

    [Fact]
    public void WalkAfterALongDashToTheRight_IsTheSame()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 100),
            CatchTestBeatmap.Circle(1125, 275),
            CatchTestBeatmap.Circle(1250, 375)
        );

        Assert.Equal(3.6f, objects[1].DistanceToDash, 0.1f);
    }

    /// <summary>
    /// Left and right are the same to the catcher, as long as it keeps moving. Standing still is
    /// the one exception, see <see cref="StandingStill_CountsAsGoingLeftForHyperdashes"/>.
    /// </summary>
    [Fact]
    public void MirroredPatterns_HaveTheSameMovements()
    {
        var random = new Random(5);

        for (var pattern = 0; pattern < 50; pattern++)
        {
            var time = 1000;
            var x = 32;
            var objects = Enumerable
                .Range(0, 40)
                .Select(_ =>
                {
                    // Every object somewhere else than the one before, so the catcher never stands still.
                    x = (x + random.Next(1, 8) * 64) % 512;
                    return (Time: time += random.Next(1, 5) * 62, X: x);
                })
                .ToArray();

            var plain = CalculateFor(
                objects.Select(o => CatchTestBeatmap.Circle(o.Time, o.X)).ToArray()
            );
            var mirrored = CalculateFor(
                objects.Select(o => CatchTestBeatmap.Circle(o.Time, 512 - o.X)).ToArray()
            );

            // Nothing follows the last one.
            for (var i = 0; i < plain.Count - 1; i++)
            {
                Assert.Equal(plain[i].MovementType, mirrored[i].MovementType);
                Assert.Equal(plain[i].DistanceToHyper, mirrored[i].DistanceToHyper, 0.01f);
                Assert.Equal(plain[i].DistanceToDash, mirrored[i].DistanceToDash, 0.01f);
            }
        }
    }

    /// <summary> A hyperdash ends with the catcher right below the fruit, so the next one has its full width again. </summary>
    [Fact]
    public void MovementAfterAHyperdash_HasTheFullCatcher()
    {
        var objects = CalculateFor(
            CatchTestBeatmap.Circle(1000, 0),
            CatchTestBeatmap.Circle(1062, 300),
            CatchTestBeatmap.Circle(1312, 400)
        );

        Assert.Equal(CatchMovementType.Hyperdash, objects[0].MovementType);
        // 245.83 px of dashing and 60.85 px of catcher for 100 px.
        Assert.Equal(206.7f, objects[1].DistanceToHyper, 0.1f);
    }
}
