using System.Globalization;
using MapsetVerifier.Parser.Objects.TimingLines;

namespace MapsetVerifier.Parser.Objects.HitObjects.Catch;

public class JuiceStream : Slider, ICatchHitObject
{
    /// <summary> The game places no ticks beyond this many, which only extreme timing lines could reach. </summary>
    private const int MaxTicks = 1_000_000;

    public JuiceStream(string[] args, Beatmap beatmap)
        : base(args, beatmap)
    {
        // Every part of the slider is caught separately, so each can be a hyperdash of its own.
        gamePath = GameSliderPath.Create(this);
        Parts.AddRange(
            CreateParts()
                .Select(part => new JuiceStreamPart(
                    PartCode(part.Time, part.Progress),
                    beatmap,
                    this,
                    part.Kind
                ))
                .OrderBy(part => part.Time)
        );
    }

    private readonly osu.Game.Rulesets.Objects.SliderPath gamePath;

    public double Time => time;
    public float DistanceToHyper { get; set; } = float.PositiveInfinity;
    public float DistanceToDash { get; set; } = float.PositiveInfinity;
    public CatchMovementType MovementType { get; set; }
    public CatchNoteDirection NoteDirection { get; set; }

    public string GetNoteTypeName() => "Slider head";

    /// <summary>
    ///     Works out the drops, repeats and tail exactly as the game does. A hair of a millisecond or a few
    ///     pixels decide whether a movement is a hyperdash, which the approximate path and float timing the
    ///     rest of the slider uses are not precise enough for.
    /// </summary>
    private IEnumerable<(double Time, double Progress, JuiceStreamPart.PartKind Kind)> CreateParts()
    {
        var timingLine = beatmap.GetTimingLine<UninheritedLine>(time);
        var svMult = beatmap.GetSliderVelocityLine(time)?.SvMult ?? 1.0;

        // The green line is turned back into a beat length and rounded to a float, a quirk from osu-stable.
        var svBeatLength = svMult > 0 ? Math.Clamp((float)(100 / svMult), 10f, 1000f) / 100.0 : 1;
        var beatLength = (timingLine?.msPerBeat ?? double.NaN) * svBeatLength;
        var velocity = 100 * beatmap.DifficultySettings.exactSliderMultiplier / beatLength;

        // Before file format 8, slider velocity doesn't change the distance between ticks.
        var tickDistance =
            velocity
            * timingLine?.msPerBeat
            / beatmap.DifficultySettings.sliderTickRate
            / (beatmap.FileFormatVersion < 8 ? svMult : 1);

        var length = gamePath.Distance;
        var spanCount = Math.Max(1, EdgeAmount);
        var spanDuration = spanCount * length / velocity / spanCount;

        if (!double.IsFinite(spanDuration) || tickDistance is not { } distanceBetweenTicks)
            yield break;

        distanceBetweenTicks = Math.Clamp(distanceBetweenTicks, 0, length);
        var hasTicks =
            distanceBetweenTicks > 0 && length / distanceBetweenTicks * spanCount <= MaxTicks;
        var minDistanceFromEnd = velocity * 10;

        for (var span = 0; span < spanCount; span++)
        {
            var spanStartTime = time + span * spanDuration;
            var reversed = span % 2 == 1;

            for (
                var distance = distanceBetweenTicks;
                hasTicks && distance <= length;
                distance += distanceBetweenTicks
            )
            {
                if (distance >= length - minDistanceFromEnd)
                    break;

                var pathProgress = distance / length;
                var timeProgress = reversed ? 1 - pathProgress : pathProgress;

                yield return (
                    spanStartTime + timeProgress * spanDuration,
                    pathProgress,
                    JuiceStreamPart.PartKind.Drop
                );
            }

            if (span < spanCount - 1)
                yield return (
                    spanStartTime + spanDuration,
                    reversed ? 0 : 1,
                    JuiceStreamPart.PartKind.Repeat
                );
        }

        yield return (
            time + spanCount * spanDuration,
            spanCount % 2 == 1 ? 1 : 0,
            JuiceStreamPart.PartKind.Tail
        );
    }

    private string[] PartCode(double partTime, double progress)
    {
        var x = Math.Clamp(UnstackedPosition.X + gamePath.PositionAt(progress).X, 0, 512);

        // Make sure we make a copy to not modify the original juice stream code
        var codeClone = ((string)code.Clone()).Split(',');
        codeClone[0] = x.ToString(CultureInfo.InvariantCulture);
        codeClone[2] = partTime.ToString(CultureInfo.InvariantCulture);
        return codeClone;
    }

    /// <summary>All parts belonging to this juice stream excluding the head (repeats, tail, drops).</summary>
    public List<JuiceStreamPart> Parts { get; } = [];

    /// <summary>Represents a slider component (repeat, tail, drop) for catch movement.</summary>
    public class JuiceStreamPart(
        string[] args,
        Beatmap beatmap,
        JuiceStream parent,
        JuiceStreamPart.PartKind kind
    ) : HitObject(args, beatmap), ICatchHitObject
    {
        public enum PartKind
        {
            Repeat,
            Tail,
            Drop,
        }

        public readonly JuiceStream Parent = parent;
        public PartKind Kind { get; } = kind;
        public double Time => time;
        public float DistanceToHyper { get; set; } = float.PositiveInfinity;
        public float DistanceToDash { get; set; } = float.PositiveInfinity;
        public CatchMovementType MovementType { get; set; }
        public CatchNoteDirection NoteDirection { get; set; }

        public string GetNoteTypeName() =>
            Kind switch
            {
                PartKind.Repeat => "Slider repeat",
                PartKind.Tail => "Slider tail",
                _ => "Drop",
            };
    }
}
