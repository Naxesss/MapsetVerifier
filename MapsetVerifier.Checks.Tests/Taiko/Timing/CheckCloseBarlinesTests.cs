using MapsetVerifier.Checks.Taiko.Timing;
using MapsetVerifier.Framework.Objects;
using Xunit;

namespace MapsetVerifier.Checks.Tests.Taiko.Timing;

public class CheckCloseBarlinesTests
{
    // 4/4 at 500ms/beat → metronome 2000ms, half 1000ms

    [Fact]
    public void FlagsProblemWhenRestAtOrBelowHalfMetronome()
    {
        // Last barline at 2000, next red at 2400 → rest = 400 ≈ 1/1
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "2400,500,4,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("very close to the previous barline (1/1)", issue.message);
        Assert.Contains("00:02:400", issue.message);
    }

    [Fact]
    public void FlagsProblemWhenRestExactlyAtHalfMetronome()
    {
        // Last barline at 2000, next red at 3000 → rest = 1000 = 2/1
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "3000,500,4,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("very close to the previous barline (2/1)", issue.message);
        Assert.Contains("00:03:000", issue.message);
    }

    [Fact]
    public void FlagsWarningWhenRestBetweenHalfAndFullMetronome()
    {
        // Last barline at 2000, next red at 3500 → rest = 1500 = 3/1
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "3500,500,4,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("close to the previous barline (3/1)", issue.message);
        Assert.DoesNotContain("rounding error", issue.message);
        Assert.Contains("00:03:500", issue.message);
    }

    [Fact]
    public void FlagsProblemWithSubBeatSnapLabel()
    {
        // Last barline at 2000, next red at 2250 → rest = 250 = 1/2
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "2250,500,4,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("very close to the previous barline (1/2)", issue.message);
    }

    [Fact]
    public void DoesNotFlagExactMeasureBoundary()
    {
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "4000,500,4,2,0,100,1,0"]);

        Assert.Empty(issues);
    }

    [Fact]
    public void DoesNotFlagWhenJustShyOfCompleteMeasureDueToBpmRounding()
    {
        // 1ms short of 4/4: last downbeat is a full measure away, not a close barline.
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "3999,500,4,2,0,100,1,0"]);

        Assert.Empty(issues);
    }

    [Fact]
    public void DoesNotFlagExactDownbeatWhenTruncated180BpmOvershootsMeasure()
    {
        // 180 BPM stored as 333.333333333333; 6/4 * beat length is ~2e-12 ms
        // under 2000, so the next red line modulo-wraps instead of landing on 0.
        var issues = RunCheck(
            timingPoints:
            [
                "167139,333.333333333333,6,1,0,70,1,0",
                "169139,333.333333333333,4,1,0,75,1,0",
            ]
        );

        Assert.Empty(issues);
    }

    [Theory]
    // Alter//Strife [Fracture]
    [InlineData(302139, "333.333333333333", 4, 306139, "05:06:139")]
    [InlineData(307805, "333.333333333333", 4, 315805, "05:15:805")]
    // Phronesis, exact downbeats and a third of a millisecond past one
    [InlineData(1977, "333.333333333333", 6, 3977, "00:03:977")]
    [InlineData(3977, "333.333333333333", 5, 5644, "00:05:644")]
    public void FlagsProblemWhenStableTruncatesBarlineTo1MsBeforeRedLine(
        int offset,
        string msPerBeat,
        int meter,
        int nextOffset,
        string timestamp
    )
    {
        var issues = RunCheck(
            timingPoints:
            [
                $"{offset},{msPerBeat},{meter},1,0,85,1,0",
                $"{nextOffset},{msPerBeat},4,1,0,85,1,0",
            ]
        );

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("very close to the previous barline (1 ms)", issue.message);
        Assert.Contains(timestamp, issue.message);
    }

    [Fact]
    public void FlagsBarlineRightBeforeRedLineWhenOnlyFirstBarlineIsOmitted()
    {
        // The omit hides the barline at 1977, but not the one at 3976.999999999998.
        var issues = RunCheck(
            timingPoints:
            [
                "1977,333.333333333333,6,1,0,40,1,8",
                "3977,333.333333333333,5,1,0,40,1,0",
            ]
        );

        Assert.Equal(Issue.Level.Problem, Assert.Single(issues).level);
    }

    [Fact]
    public void DoesNotFlagWhenOmittedLineLastsLessThanAMeasure()
    {
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,8", "400,500,4,2,0,100,1,0"]);

        Assert.Empty(issues);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-500")]
    [InlineData("NaN")]
    [InlineData("1E-300")]
    public void DoesNotFlagOrHangOnUnusableBeatLengths(string msPerBeat)
    {
        var issues = RunCheck(
            timingPoints: [$"0,{msPerBeat},4,2,0,100,1,0", "2400,500,4,2,0,100,1,0"]
        );

        Assert.Empty(issues);
    }

    [Fact]
    public void DoesNotFlagYobanashiDeceiveRedLineResets()
    {
        // 260 BPM stored as 230.769230769231; integer red lines land 0.15–0.85ms
        // short of a complete 4/4 measure (JIN - Yobanashi Deceive).
        var issues = RunCheck(
            timingPoints:
            [
                "212,230.769230769231,4,2,0,100,1,0",
                "86981,230.769230769231,4,2,0,100,1,0",
                "157134,461.538461538462,4,2,0,100,1,0",
                "158980,230.769230769231,4,2,0,100,1,0",
            ]
        );

        Assert.Empty(issues);
    }

    [Fact]
    public void SkipsWhenNextRedOmitsBarline()
    {
        // Would be Problem (rest = 400) without omit; effects 8 = OmitBarLine
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "2400,500,4,2,0,100,1,8"]);

        Assert.Empty(issues);
    }

    [Fact]
    public void FlagsWarningForSubHalfMillisecondRest()
    {
        // rest = 0.2 → soft Warning (possible float / borderline visibility)
        var issues = RunCheck(timingPoints: ["0,500,4,2,0,100,1,0", "2000.2,500,4,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Warning, issue.level);
        Assert.Contains("close to the previous barline (less than 1 ms)", issue.message);
        Assert.DoesNotContain("rounding error", issue.message);
    }

    [Fact]
    public void FlagsThreeFourMeterUsingItsMetronome()
    {
        // 3/4 at 500ms/beat → metronome 1500, half 750
        // Last barline at 1500, next red at 1900 → rest = 400 → Problem (1/1)
        var issues = RunCheck(timingPoints: ["0,500,3,2,0,100,1,0", "1900,500,3,2,0,100,1,0"]);

        var issue = Assert.Single(issues);
        Assert.Equal(Issue.Level.Problem, issue.level);
        Assert.Contains("very close to the previous barline (1/1)", issue.message);
        Assert.Contains("00:01:900", issue.message);
    }

    private static List<Issue> RunCheck(IEnumerable<string> timingPoints)
    {
        using var context = CheckTestContext.CreateFromOsuFiles([
            ("test.osu", BuildTaikoOsu("Test", timingPoints)),
        ]);

        return context.RunBeatmapCheck<CheckCloseBarlines>("Test");
    }

    private static string BuildTaikoOsu(string version, IEnumerable<string> timingPoints) =>
        string.Join(
            "\n",
            "osu file format v14",
            "[General]",
            "AudioFilename:",
            "Mode: 1",
            "[Metadata]",
            "Title:Close Barlines",
            "Artist:Tests",
            "Creator:Tests",
            $"Version:{version}",
            "[Difficulty]",
            "CircleSize:5",
            "HPDrainRate:5",
            "OverallDifficulty:5",
            "ApproachRate:5",
            "SliderMultiplier:1.4",
            "SliderTickRate:1",
            "[Events]",
            "[TimingPoints]",
            string.Join('\n', timingPoints),
            "[HitObjects]",
            "256,192,1000,1,0,0:0:0:0:"
        );
}
