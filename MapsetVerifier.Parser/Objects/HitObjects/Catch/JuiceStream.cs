using System.Globalization;

namespace MapsetVerifier.Parser.Objects.HitObjects.Catch;

public class JuiceStream(string[] args, Beatmap beatmap) : Slider(args, beatmap), ICatchHitObject
{
    public double Time => time;
    public float DistanceToHyper { get; set; } = float.PositiveInfinity;
    public float DistanceToDash { get; set; } = float.PositiveInfinity;
    public CatchMovementType MovementType { get; set; }
    public CatchNoteDirection NoteDirection { get; set; }

    public string GetNoteTypeName() => "Slider head";

    /// <summary> Adds a part where the game puts it, see <see cref="GameCatchObjects" />. </summary>
    internal JuiceStreamPart AddPart(double partTime, float x, JuiceStreamPart.PartKind kind)
    {
        // Make sure we make a copy to not modify the original juice stream code
        var codeClone = ((string)code.Clone()).Split(',');
        codeClone[0] = x.ToString(CultureInfo.InvariantCulture);
        codeClone[2] = partTime.ToString(CultureInfo.InvariantCulture);

        var part = new JuiceStreamPart(codeClone, beatmap, this, kind);
        Parts.Add(part);

        return part;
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
