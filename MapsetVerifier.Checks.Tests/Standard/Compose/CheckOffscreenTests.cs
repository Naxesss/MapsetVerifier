using MapsetVerifier.Checks.Standard.Compose;
using MapsetVerifier.Framework.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.Standard.Compose;

public class CheckOffscreenTests
{
    // At CS 5 the circle radius is a little over 32, so with the lower limit at 428 an object is
    // offscreen from y 396 onwards, and borderline at y 395.
    private static CheckTestContext CreateContext(params string[] hitObjects) =>
        CheckTestContext.CreateFromOsu(
            new OsuBuilder()
                .Title("Offscreen")
                .CircleSize(5)
                .WithDefaultTiming()
                .HitObjects(hitObjects.ToList())
        );

    [Fact]
    public void CircleWellInsideScreen_DoesNotFlag()
    {
        using var context = CreateContext(TestHitObjects.Circle(1000, y: 340));

        Assert.Empty(context.RunBeatmapCheck<CheckOffscreen>("Test"));
    }

    [Fact]
    public void CircleOffscreenAtBottom_FlagsProblem()
    {
        using var context = CreateContext(TestHitObjects.Circle(1000, y: 397));

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("Circle is offscreen", issue.message);
    }

    [Fact]
    public void CircleAlmostTouchingBottomEdge_FlagsBorderlineWarning()
    {
        using var context = CreateContext(TestHitObjects.Circle(1000, y: 395));

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("Circle is only 0.98 px away from being offscreen", issue.message);
    }

    [Fact]
    public void CircleJustOutsideBorderlineMargin_DoesNotFlag()
    {
        using var context = CreateContext(TestHitObjects.Circle(1000, y: 394));

        Assert.Empty(context.RunBeatmapCheck<CheckOffscreen>("Test"));
    }

    [Fact]
    public void CircleHalfAPixelFromEdge_ReportsRemainingMargin()
    {
        // Not expressible through integer positions, so the head is placed a pixel higher and
        // the tail of a linear slider is used to land half a pixel away from the edge instead.
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "256:396", length: 95.5, y: 300)
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("Slider tail is only 0.48 px away from being offscreen", issue.message);
    }

    [Fact]
    public void SliderTailOffscreenAtBottom_FlagsProblem()
    {
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "256:400", length: 100, y: 300)
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("Slider tail is offscreen", issue.message);
    }

    [Fact]
    public void SliderTailAlmostTouchingBottomEdge_FlagsBorderlineWarningOnce()
    {
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "256:396", length: 95, y: 300)
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("Slider tail is only 0.98 px away from being offscreen", issue.message);
    }

    [Fact]
    public void SliderTailAlmostTouchingRightEdge_FlagsBorderlineWarning()
    {
        // The right limit is 579, so with a radius of a little over 32 the body almost reaches the edge at
        // x 546, which is outside the playfield and therefore not moved back in by the game.
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "546:192", length: 290, x: 256)
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("Slider tail is only 0.98 px away from being offscreen", issue.message);
    }

    [Fact]
    public void SliderBodyAlmostTouchingBottomEdge_FlagsBorderlineWarning()
    {
        // Reverses back to the head, so only the body itself comes close to the edge.
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "256:396", slides: 2, length: 95, y: 300)
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("Slider body is only 0.98 px away from being offscreen", issue.message);
    }

    [Fact]
    public void BezierSliderWithRedAnchorNearTopEdge_FlagsBorderlineWarning()
    {
        // The red anchor at 144:-23 is the topmost point of the path and leaves 0.52 px at CS 4,
        // which the path sampling used to cut the corner of, reporting several pixels of margin.
        using var context = CheckTestContext.CreateFromOsu(
            new OsuBuilder()
                .Title("Offscreen")
                .CircleSize(4)
                .SliderMultiplier(2.4f)
                .WithDefaultTiming()
                .HitObjects("150,39,1000,6,0,B|144:-23|144:-23|173:105,1,180,0|0,0:0|0:0,0:0:0:0:")
        );

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Equal(Issue.Level.Warning, issue.level);
        // The exact figure follows the sampling, which lands a fraction of a pixel off the anchor.
        Assert.Contains("Slider body is only 0.", issue.message);
    }

    [Fact]
    public void SliderWellInsideScreen_DoesNotFlag()
    {
        using var context = CreateContext(
            TestHitObjects.Slider(1000, curvePoints: "256:340", length: 100, y: 240)
        );

        Assert.Empty(context.RunBeatmapCheck<CheckOffscreen>("Test"));
    }

    [Theory]
    [InlineData(256, 0)]
    [InlineData(0, 192)]
    [InlineData(512, 192)]
    public void SpinnersAndHeadsWithinThePlayfield_AreFine(int x, int y)
    {
        using var context = CreateContext(
            TestHitObjects.Spinner(500, 900),
            TestHitObjects.Circle(1000, x: x, y: y)
        );

        Assert.Empty(context.RunBeatmapCheck<CheckOffscreen>("Test"));
    }

    [Theory]
    [InlineData(-60, 192)]
    [InlineData(575, 192)]
    [InlineData(256, -60)]
    public void HeadsOutsideThePlayfield_AreMovedBackByTheGame(int x, int y)
    {
        using var context = CreateContext(TestHitObjects.Circle(1000, x: x, y: y));

        var issue = Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test"));
        Assert.Contains("Circle would be offscreen", issue.message);
    }

    [Theory]
    [InlineData("B", "306:560|356:300", 290)]
    [InlineData("P", "306:396|356:300", 250)]
    public void CurvedBodyPastTheBottom_IsAProblem(string type, string points, double length)
    {
        using var context = CreateContext(
            TestHitObjects.Slider(1000, type, points, length: length, y: 300)
        );

        Assert.Contains(
            "Slider body is",
            Assert.Single(context.RunBeatmapCheck<CheckOffscreen>("Test")).message
        );
    }

    [Theory]
    [InlineData(12, true)] // Stacked up and to the left.
    [InlineData(3, false)]
    public void StackedAtTheTop_MayBeOffscreen(int count, bool expected)
    {
        using var context = CreateContext([
            .. Enumerable.Range(0, count).Select(i => TestHitObjects.Circle(1000 + i * 20, 256, 0)),
        ]);

        Assert.Equal(expected, context.RunBeatmapCheck<CheckOffscreen>("Test").Count > 0);
    }
}
