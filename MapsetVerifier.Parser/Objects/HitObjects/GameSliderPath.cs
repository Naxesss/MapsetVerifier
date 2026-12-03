using System.Globalization;
using osu.Framework.Utils;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Objects.Types;
using Vector2 = osuTK.Vector2;

namespace MapsetVerifier.Parser.Objects.HitObjects;

/// <summary>
///     Builds the path of a slider exactly as the game does, relative to the start of the slider. Use this
///     where a few pixels matter, as <see cref="Slider.PathPxPositions" /> and
///     <see cref="Slider.GetPathPosition(double)" /> are only approximations.
/// </summary>
public static class GameSliderPath
{
    public static SliderPath Create(Slider slider) =>
        new(GetControlPoints(slider).ToArray(), GetExactPixelLength(slider));

    /// <summary>
    ///     The length as written rather than <see cref="Slider.PixelLength" />, which is a float, while the game
    ///     reads it as a double. A slider end can otherwise land a hair before a whole millisecond.
    /// </summary>
    private static double GetExactPixelLength(Slider slider) =>
        double.TryParse(
            slider.code.Split(',')[7],
            NumberStyles.Float,
            CultureInfo.InvariantCulture,
            out var length
        )
            ? Math.Max(0, length)
            : slider.PixelLength;

    /// <summary>
    ///     Reads the curves of a slider like the game does: every letter starts a new curve, as does a node
    ///     in the same place as the one before it.
    /// </summary>
    private static List<PathControlPoint> GetControlPoints(Slider slider)
    {
        var start = slider.UnstackedPosition;
        var origin = new Vector2(start.X, start.Y);
        var segments = new List<(PathType Type, List<Vector2> Points)>();

        foreach (var part in slider.code.Split(',')[5].Split('|'))
        {
            if (part.Length > 0 && char.IsLetter(part[0]))
            {
                segments.Add((GetPathType(part), segments.Count == 0 ? [Vector2.Zero] : []));
                continue;
            }

            var node = part.Split(':');

            if (node.Length < 2 || segments.Count == 0)
                continue;

            segments[^1]
                .Points.Add(
                    new Vector2(
                        (int)double.Parse(node[0], CultureInfo.InvariantCulture),
                        (int)double.Parse(node[1], CultureInfo.InvariantCulture)
                    ) - origin
                );
        }

        segments.RemoveAll(segment => segment.Points.Count == 0);

        var controlPoints = new List<PathControlPoint>();

        for (var i = 0; i < segments.Count; i++)
        {
            var (type, points) = segments[i];

            if (type == PathType.PERFECT_CURVE)
            {
                // A curve ends where the next one starts.
                var all = i + 1 < segments.Count ? [.. points, segments[i + 1].Points[0]] : points;

                if (all.Count != 3)
                    type = PathType.BEZIER;
                else if (IsLinear(all[0], all[1], all[2]))
                    type = PathType.LINEAR;
            }

            controlPoints.Add(new PathControlPoint(points[0], type));

            for (var j = 1; j < points.Count; j++)
            {
                // The first of two nodes in the same place starts the new curve, and the second isn't needed.
                // Catmull curves are always one curve, and a double node at the end has nothing to start.
                if (
                    j > 1
                    && j < points.Count - 1
                    && points[j] == points[j - 1]
                    && type != PathType.CATMULL
                )
                {
                    controlPoints[^1].Type = type;
                    continue;
                }

                controlPoints.Add(new PathControlPoint(points[j]));
            }
        }

        return controlPoints;
    }

    private static bool IsLinear(Vector2 a, Vector2 b, Vector2 c) =>
        Precision.AlmostEquals(0, (b.Y - a.Y) * (c.X - a.X) - (b.X - a.X) * (c.Y - a.Y));

    private static PathType GetPathType(string text) =>
        text[0] switch
        {
            'B' when int.TryParse(text[1..], out var degree) && degree > 0 => PathType.BSpline(
                degree
            ),
            'B' => PathType.BEZIER,
            'L' => PathType.LINEAR,
            'P' => PathType.PERFECT_CURVE,
            _ => PathType.CATMULL,
        };
}
