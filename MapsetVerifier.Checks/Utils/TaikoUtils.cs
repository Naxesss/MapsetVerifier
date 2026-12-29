using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.HitObjects.Taiko;
using MapsetVerifier.Parser.Objects.TimingLines;
using MathNet.Numerics;
using static MapsetVerifier.Checks.Utils.GeneralUtils;

namespace MapsetVerifier.Checks.Utils;

public static class TaikoUtils
{
    /// <summary> The most barlines to step through in a timing section, far beyond any real map. </summary>
    private const int MaxBarlines = 1_000_000;

    /// <summary>
    /// Returns the normalized milliseconds per beat for the timing line.
    /// Normalizes the BPM using the following logic:
    /// <list type="bullet">
    /// <item><description>If the BPM is less than 110 BPM, the snap divisor is halved.</description></item>
    /// <item><description>If the BPM is greater than 270 BPM, the snap divisor is doubled.</description></item>
    /// <item><description>If the BPM is greater than 130 BPM, the snap divisor is multiplied by 1.5.</description></item>
    /// </list>
    /// </summary>
    public static double GetNormalizedMsPerBeat(this UninheritedLine line)
    {
        double result = line.msPerBeat;

        // Can't be brought into the range below.
        if (!(result > 0) || double.IsInfinity(result))
            return result;

        while (result <= 60000.0 / 270.0) // 270 BPM
            result *= 2;

        while (result >= (60000.0 / 110.0)) // 110 BPM
            result /= 2;

        while (result >= (60000.0 / 130.0)) // 130 BPM
            result /= 1.5;

        return result;
    }

    /// <summary>
    ///     Returns the pattern spacing in milliseconds for the hit object.
    ///     Pattern spacing represents the time gap between notes in a pattern.
    /// </summary>
    public static double GetPatternSpacingMs(this HitObject current)
    {
        var previous = current.Prev(true);
        var next = current.Next(true);

        var gapBeforeMs = current.time - (previous?.time ?? 0);
        var gapAfterMs = (next?.time ?? double.MaxValue) - current.time;

        if (current.IsNotInPattern())
        {
            return 0;
        }

        if (current.IsAtBeginningOfPattern())
        {
            return gapAfterMs;
        }

        if (current.IsAtEndOfPattern())
        {
            return gapBeforeMs;
        }

        // if in middle of pattern, pattern spacing is based on which side has the smaller snap divisor
        return Math.Min(gapBeforeMs, gapAfterMs);
    }

    /// <summary>
    ///     Returns the offset in milliseconds from the previous barline to the given time.
    /// </summary>
    public static double GetOffsetFromPrevBarlineMs(Beatmap beatmap, double time)
    {
        var timing = beatmap.GetTimingLine<UninheritedLine>(time);
        if (timing == null)
        {
            return 0;
        }

        var barlineGap = timing.msPerBeat * timing.Meter;

        return (time - timing.Offset) % barlineGap;
    }

    /// <summary>
    ///     Returns the offset in milliseconds from the next barline to the given time.
    /// </summary>
    public static double GetOffsetFromNextBarlineMs(Beatmap beatmap, double time)
    {
        var timing = beatmap.GetTimingLine<UninheritedLine>(time);
        if (timing == null)
        {
            return 0;
        }

        var barlineGap = timing.msPerBeat * timing.Meter;

        var offsetFromNextImplicitBarline = ((time - timing.Offset) % barlineGap) - barlineGap;
        var nextRedLine = beatmap.GetNextTimingLine<UninheritedLine>(time);

        // The next red line has a barline of its own, if it starts before this one's next.
        return nextRedLine != null
            ? Math.Max(offsetFromNextImplicitBarline, time - nextRedLine.Offset)
            : offsetFromNextImplicitBarline;
    }

    /// <summary>
    ///     Returns the offset in milliseconds from the nearest barline to the given time.
    /// </summary>
    public static double GetOffsetFromNearestBarlineMs(Beatmap beatmap, double time)
    {
        return TakeLowerAbsValue(
            GetOffsetFromPrevBarlineMs(beatmap, time),
            GetOffsetFromNextBarlineMs(beatmap, time)
        );
    }

    /// <summary>
    ///     Returns the milliseconds until the next barline strictly after <paramref name="time" />.
    /// </summary>
    public static double GetMsUntilNextBarline(Beatmap beatmap, double time)
    {
        var timing = beatmap.GetTimingLine<UninheritedLine>(time);
        if (timing == null)
            return 0;

        var barlineGap = timing.msPerBeat * timing.Meter;
        var fromPrev = GetOffsetFromPrevBarlineMs(beatmap, time);

        if (fromPrev <= Common.ROUNDING_ERROR_MARGIN)
            return barlineGap;

        return barlineGap - fromPrev;
    }

    /// <summary>
    ///     Returns the time of the last barline the red line generates before the given time, or null if it has none.
    ///     <para />
    ///     Repeatedly adds the measure length like osu!stable does, rather than using a modulo, as the accumulated
    ///     rounding error decides whether a barline on the next red line's downbeat ends up just before it.
    /// </summary>
    public static double? GetLastBarlineBefore(UninheritedLine line, double endTime)
    {
        var barlineGap = line.msPerBeat * line.Meter;

        // Leaves out invalid (NaN, zero or negative) timing, and measures so short that stepping through them stalls.
        if (!(barlineGap > 0) || (endTime - line.Offset) / barlineGap > MaxBarlines)
            return null;

        double? last = null;

        for (
            var time = line.OmitsBarLine ? line.Offset + barlineGap : line.Offset;
            time < endTime;
            time += barlineGap
        )
            last = time;

        return last;
    }

    /// <summary>
    ///     Returns whether <paramref name="time" /> lies on a barline (within editor snap tolerance).
    ///     Matches downbeats at the start of a measure and just before the next (phase wrap).
    /// </summary>
    public static bool IsOnBarline(Beatmap beatmap, double time)
    {
        var timing = beatmap.GetTimingLine<UninheritedLine>(time);
        if (timing == null)
            return false;

        var barlineGap = timing.msPerBeat * timing.Meter;
        var fromPrev = GetOffsetFromPrevBarlineMs(beatmap, time);
        var fromNext = barlineGap - fromPrev;

        return fromPrev <= Common.MS_EPSILON || fromNext <= Common.MS_EPSILON;
    }

    /// <summary>
    ///     Returns whether a barline at <paramref name="barlineTime" /> is rendered (not hidden by omit).
    /// </summary>
    public static bool IsBarlineVisible(Beatmap beatmap, double barlineTime)
    {
        if (!IsOnBarline(beatmap, barlineTime))
            return false;

        foreach (var line in beatmap.TimingLines.OfType<UninheritedLine>())
        {
            if (!line.OmitsBarLine)
                continue;

            var firstBarlineAfter = IsOnBarline(beatmap, line.Offset)
                ? line.Offset
                : line.Offset + GetMsUntilNextBarline(beatmap, line.Offset);

            if (barlineTime.AlmostEqual(firstBarlineAfter))
                return false;
        }

        return true;
    }

    /// <summary>
    ///     Returns the offset in milliseconds from the previous barline to the hit object's head (start time).
    /// </summary>
    public static double GetHeadOffsetFromPrevBarlineMs(this HitObject current) =>
        GetOffsetFromPrevBarlineMs(current.beatmap, current.time);

    /// <summary>
    ///     Returns the offset in milliseconds from the next barline to the hit object's head (start time).
    /// </summary>
    public static double GetHeadOffsetFromNextBarlineMs(this HitObject current) =>
        GetOffsetFromNextBarlineMs(current.beatmap, current.time);

    /// <summary>
    ///     Returns the offset in milliseconds from the nearest barline to the hit object's head (start time).
    /// </summary>
    public static double GetHeadOffsetFromNearestBarlineMs(this HitObject current) =>
        GetOffsetFromNearestBarlineMs(current.beatmap, current.time);

    /// <summary>
    ///     Returns the offset in milliseconds from the previous barline to the hit object's tail (end time).
    /// </summary>
    public static double GetTailOffsetFromPrevBarlineMs(this HitObject current) =>
        GetOffsetFromPrevBarlineMs(current.beatmap, current.GetEndTime());

    /// <summary>
    ///     Returns the offset in milliseconds from the next barline to the hit object's tail (end time).
    /// </summary>
    public static double GetTailOffsetFromNextBarlineMs(this HitObject current) =>
        GetOffsetFromNextBarlineMs(current.beatmap, current.GetEndTime());

    /// <summary>
    ///     Returns the offset in milliseconds from the nearest barline to the hit object's tail (end time).
    /// </summary>
    public static double GetTailOffsetFromNearestBarlineMs(this HitObject current) =>
        GetOffsetFromNearestBarlineMs(current.beatmap, current.GetEndTime());
}
