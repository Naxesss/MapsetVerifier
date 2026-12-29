using System.Globalization;
using System.Numerics;
using MapsetVerifier.Parser.Exceptions;
using MapsetVerifier.Parser.Objects.TimingLines;
using MapsetVerifier.Parser.Statics;
using MathNet.Numerics;
using osu.Game.Rulesets.Objects;

namespace MapsetVerifier.Parser.Objects.HitObjects
{
    public class Slider : Stackable
    {
        /// <summary> Determines how slider nodes affect the resulting shape of the slider. </summary>
        public enum Curve
        {
            Linear,
            Passthrough,
            Bezier,
            Catmull,

            /// <summary> Lazer-only curve type, written as "B" followed by its polynomial degree. </summary>
            BSpline,
        }

        // 319,179,1392,6,0,L|389:160,2,62.5,2|0|0,0:0|0:0|0:0,0:0:0:0:
        // x, y, time, typeFlags, hitsound, (sliderPath, edgeAmount, pixelLength, hitsoundEdges, additionEdges,) extras

        /// <summary> Anything beyond is refused by the game as well, and would take forever to work out. </summary>
        private const int MaxEdgeAmount = 9000;

        /// <summary> As above, for slider ticks, which only extreme timing lines could bring that close to each other. </summary>
        private const int MaxTicks = 1_000_000;

        /// <summary> Increase this to improve performance but lower accuracy. </summary>
        private const double PATH_STEP_SIZE = 1;

        public Curve CurveType { get; }

        /// <summary> The polynomial degree of the curve, only applicable to b-splines (0 otherwise). </summary>
        public int CurveDegree { get; }

        public int EdgeAmount { get; }
        public HitSample.SamplesetType EndAddition { get; }

        public HitSounds EndHitSound { get; }
        public HitSample.SamplesetType EndSampleset { get; }

        public double EndTime { get; }
        public List<Vector2> NodePositions { get; }

        /// <summary>
        ///     The positions along the curve, about a pixel apart and without stacking. Worked out on
        ///     first use, as few things need it and it is by far the most expensive part of a slider.
        /// </summary>
        public List<Vector2> PathPxPositions => pathPxPositions ??= GetPathPxPositions();
        public float PixelLength { get; }
        public List<Vector2> RedAnchorPositions { get; }
        public List<HitSample.SamplesetType> ReverseAdditions { get; }

        public List<HitSounds> ReverseHitSounds { get; }
        public List<HitSample.SamplesetType> ReverseSamplesets { get; }
        public List<double> SliderTickTimes { get; }
        public HitSample.SamplesetType StartAddition { get; }

        // Hit sounding
        public HitSounds StartHitSound { get; }
        public HitSample.SamplesetType StartSampleset { get; }

        // Cached values
        private List<Vector2>? pathPxPositions;
        private SliderPath? gamePath;
        private double? CachedCurveDuration { get; set; }
        private double? CachedCurveLength { get; set; }
        private double? CachedSliderSpeed { get; set; }

        public Slider(string[] args, Beatmap beatmap)
            : base(args, beatmap)
        {
            (CurveType, CurveDegree) = GetSliderType(args);
            NodePositions = GetNodes(args).ToList();
            EdgeAmount = GetEdgeAmount(args);
            PixelLength = GetPixelLength(args);

            // Hit sounding
            var edgeHitSounds = GetEdgeHitSounds(args);
            var edgeAdditions = GetEdgeAdditions(args);

            StartHitSound = edgeHitSounds.Item1;
            StartSampleset = edgeAdditions.Item1;
            StartAddition = edgeAdditions.Item2;

            EndHitSound = edgeHitSounds.Item2;
            EndSampleset = edgeAdditions.Item3;
            EndAddition = edgeAdditions.Item4;

            ReverseHitSounds = edgeHitSounds.Item3.ToList();
            ReverseSamplesets = edgeAdditions.Item5.ToList();
            ReverseAdditions = edgeAdditions.Item6.ToList();

            // Non-explicit
            RedAnchorPositions = GetRedAnchors().ToList();
            EndTime = GetEndTime();
            SliderTickTimes = GetSliderTickTimes();

            UnstackedEndPosition = EdgeAmount % 2 == 1 ? GetPathEndPosition() : UnstackedPosition;

            // Difficulty
            LazyEndPosition = Position;
            LazyTravelDistance = 0;

            usedHitSamples = GetUsedHitSamples().ToList();
        }

        public sealed override Vector2 Position => base.Position;

        public Vector2 UnstackedEndPosition { get; }
        public Vector2 EndPosition => UnstackedEndPosition + Position - UnstackedPosition;

        public Vector2? LazyEndPosition { get; set; }
        public double LazyTravelDistance { get; set; }

        /*
         *  Parsing
         */

        private static (Curve curve, int degree) GetSliderType(IReadOnlyList<string> args)
        {
            var type = args[5].Split('|')[0];

            // Lazer writes b-splines as "B" followed by their polynomial degree (e.g. "B4"), which is
            // the only curve type carrying anything beyond a single letter.
            if (type.Length > 1 && type[0] == 'B')
            {
                var isDegree = int.TryParse(
                    type[1..],
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var degree
                );

                // Degrees below 1 would make the curve piecewise-constant, which has no path to follow.
                if (isDegree && degree >= 1)
                    return (Curve.BSpline, degree);
            }

            return type switch
            {
                "L" => (Curve.Linear, 0),
                "P" => (Curve.Passthrough, 0),
                "B" => (Curve.Bezier, 0),
                _ => (Curve.Catmull, 0), // Catmull is the default curve type.
            };
        }

        private IEnumerable<Vector2> GetNodes(IReadOnlyList<string> args)
        {
            // The first position is also a node in the editor, so we count that too.
            yield return Position;

            // Parses node format (e.g. P|128:50|172:291), where the first part is the curve type.
            var sliderPath = args[5].Split('|');

            for (var i = 1; i < sliderPath.Length; ++i)
            {
                var node = sliderPath[i].Split(':');

                if (node.Length < 2)
                    continue;

                var x = float.Parse(node[0], CultureInfo.InvariantCulture);
                var y = float.Parse(node[1], CultureInfo.InvariantCulture);

                if (Math.Abs(x) > MaxCoordinate || Math.Abs(y) > MaxCoordinate)
                    throw new FormatException("The path goes further away than the game reads.");

                yield return new Vector2(x, y);
            }
        }

        private static int GetEdgeAmount(IReadOnlyList<string> args)
        {
            var edgeAmount = int.Parse(args[6]);

            if (edgeAmount > MaxEdgeAmount)
                throw new FormatException($"{edgeAmount} slides are more than the game reads.");

            return edgeAmount;
        }

        private static float GetPixelLength(IReadOnlyList<string> args)
        {
            var pixelLength = float.Parse(args[7], CultureInfo.InvariantCulture);

            if (Math.Abs(pixelLength) > MaxCoordinate)
                throw new FormatException($"{pixelLength} px are longer than the game reads.");

            return pixelLength;
        }

        private Tuple<HitSounds, HitSounds, List<HitSounds>> GetEdgeHitSounds(
            IReadOnlyList<string> args
        )
        {
            HitSounds edgeStartHitSound = 0;
            HitSounds edgeEndHitSound = 0;
            var edgeReverseHitSounds = new List<HitSounds>();

            if (args.Count > 8)
            {
                // Not set in some situations (e.g. older file versions or no hit sounds).
                var edgeHitSoundStr = args[8];

                if (!edgeHitSoundStr.Contains("|"))
                    return Tuple.Create(edgeStartHitSound, edgeEndHitSound, edgeReverseHitSounds);

                var edgeHitSoundParts = edgeHitSoundStr.Split('|');

                for (var i = 0; i < edgeHitSoundParts.Length; ++i)
                {
                    var edgeHitSound = (HitSounds)int.Parse(edgeHitSoundParts[i]);

                    if (i == 0)
                        edgeStartHitSound = edgeHitSound;
                    else if (i == edgeHitSoundParts.Length - 1)
                        edgeEndHitSound = edgeHitSound;
                    else
                        // Any not first or last are for the reverses.
                        edgeReverseHitSounds.Add(edgeHitSound);
                }
            }
            else
            {
                // If an object has no complex hit sounding, it omits fields such as edge
                // hit sounds. Instead, it simply uses one hit sound over everything.
                edgeStartHitSound = hitSound;
                edgeEndHitSound = hitSound;

                for (var i = 0; i < EdgeAmount - 1; ++i)
                    edgeReverseHitSounds.Add(hitSound);
            }

            return Tuple.Create(edgeStartHitSound, edgeEndHitSound, edgeReverseHitSounds);
        }

        private Tuple<
            HitSample.SamplesetType,
            HitSample.SamplesetType,
            HitSample.SamplesetType,
            HitSample.SamplesetType,
            List<HitSample.SamplesetType>,
            List<HitSample.SamplesetType>
        > GetEdgeAdditions(string[] args)
        {
            HitSample.SamplesetType edgeStartSampleset = 0;
            HitSample.SamplesetType edgeStartAddition = 0;

            HitSample.SamplesetType edgeEndSampleset = 0;
            HitSample.SamplesetType edgeEndAddition = 0;

            var edgeReverseSamplesets = new List<HitSample.SamplesetType>();
            var edgeReverseAdditions = new List<HitSample.SamplesetType>();

            if (args.Count() > 9)
            {
                // Not set in some situations (e.g. older file versions or no hit sounds).
                var edgeAdditions = args[9];

                if (edgeAdditions.Contains("|"))
                {
                    var edgeAdditionParts = edgeAdditions.Split('|');

                    for (var i = 0; i < edgeAdditionParts.Length; ++i)
                    {
                        var edgeAdditionPart = edgeAdditionParts[i].Split(':');
                        var edgeSampleset = (HitSample.SamplesetType)int.Parse(edgeAdditionPart[0]);
                        var edgeAddition = (HitSample.SamplesetType)int.Parse(edgeAdditionPart[1]);

                        if (i == 0)
                        {
                            edgeStartSampleset = edgeSampleset;
                            edgeStartAddition = edgeAddition;
                        }
                        else if (i == edgeAdditionParts.Length - 1)
                        {
                            edgeEndSampleset = edgeSampleset;
                            edgeEndAddition = edgeAddition;
                        }
                        else
                        {
                            edgeReverseSamplesets.Add(edgeSampleset);
                            edgeReverseAdditions.Add(edgeAddition);
                        }
                    }
                }
            }
            else
            {
                // If an object has no complex hit sounding, it omits fields such as edge
                // hit sounds. Instead, it simply uses one hit sound over everything.
                edgeStartSampleset = sampleset;
                edgeEndSampleset = sampleset;

                for (var i = 0; i < EdgeAmount - 1; ++i)
                    edgeReverseSamplesets.Add(sampleset);

                edgeStartAddition = addition;
                edgeEndAddition = addition;

                for (var i = 0; i < EdgeAmount - 1; ++i)
                    edgeReverseAdditions.Add(addition);
            }

            return Tuple.Create(
                edgeStartSampleset,
                edgeStartAddition,
                edgeEndSampleset,
                edgeEndAddition,
                edgeReverseSamplesets,
                edgeReverseAdditions
            );
        }

        /*
         *  Non-Explicit
         */

        /// <summary>
        ///     Where the slider ends in the game. This used to add the end's unsnap on top, which pushed every
        ///     unsnapped end twice as far from its snap rather than leaving it where the game has it.
        /// </summary>
        private new double GetEndTime()
        {
            var endTime = time + GetCurveDuration() * EdgeAmount;

            // Broken timing (a NaN or endless beat length) leaves nothing to check the slider against.
            if (!double.IsFinite(endTime))
                throw new InvalidBeatmapDataException(
                    $"Beatmap contains NaN timing values at time {endTime}. This indicates corrupted or intentionally invalid timing data."
                );

            return endTime;
        }

        private IEnumerable<Vector2> GetRedAnchors()
        {
            for (var i = 1; i < NodePositions.Count; ++i)
                if (NodePositions[i] == NodePositions[i - 1])
                    yield return NodePositions[i];
        }

        /// <summary>
        ///     The path exactly as the game works it out, relative to the start of the slider. Worked out on first use.
        /// </summary>
        /// <remarks>
        ///     Checks read this from several threads at once. The game's path works itself out lazily on first read and
        ///     isn't safe to do so concurrently, so it is fully worked out here before any other thread can see it.
        /// </remarks>
        internal SliderPath GamePath =>
            LazyInitializer.EnsureInitialized(
                ref gamePath,
                () =>
                {
                    var path = GameSliderPath.Create(this);
                    _ = path.Distance;
                    return path;
                }
            );

        private List<Vector2> GetPathPxPositions()
        {
            var path = GamePath;
            var length = path.Distance;

            // Always start with the head, means reverse sliders' end position is more accurate.
            var positions = new List<Vector2> { UnstackedPosition };

            for (var distance = PATH_STEP_SIZE; distance < length; distance += PATH_STEP_SIZE)
            {
                var position = UnstackedPosition + ToVector(path.PositionAt(distance / length));

                // Only add the position if it's different from the previous.
                if (position != positions[^1])
                    positions.Add(position);
            }

            positions.Add(GetPathEndPosition());

            return positions;
        }

        /// <summary> The last of <see cref="PathPxPositions" />, without working out the rest of them. </summary>
        private Vector2 GetPathEndPosition() =>
            UnstackedPosition + ToVector(GamePath.PositionAt(1));

        /*
         *  Utility
         */

        /// <summary> Returns the position on the curve at a given point in time, including stacking. </summary>
        public Vector2 GetPathPosition(double time) =>
            Position + ToVector(GamePath.PositionAt(GetCurveFraction(time)));

        private static Vector2 ToVector(osuTK.Vector2 vector) => new(vector.X, vector.Y);

        /// <summary> Returns the speed of any slider starting from the given time in px/ms. </summary>
        public double GetSliderSpeed(double time)
        {
            if (CachedSliderSpeed != null)
                return CachedSliderSpeed.GetValueOrDefault();

            var timingLine = beatmap.GetTimingLine<UninheritedLine>(time);
            if (timingLine == null)
            {
                throw new InvalidBeatmapDataException(
                    $"No uninherited timing line found at time {this.time} for slider starting at {this.time}."
                );
            }

            var sliderStartTimingLine = beatmap.GetSliderVelocityLine(this.time);

            var msPerBeat = timingLine.msPerBeat;
            double effectiveSVMult = sliderStartTimingLine?.SvMult ?? 1.0;

            // osu! and catch still play sliders within 0.1x - 10x whatever the line says, so a
            // slider under a -1100 line lasts as long as under -1000. osu!stable lets taiko and mania
            // go down to 0.01x (a drumroll under 0.093x ends on its snap only then), even though
            // osu!lazer clamps them at 0.1x too.
            if (beatmap.GeneralSettings.mode is Beatmap.Mode.Standard or Beatmap.Mode.Catch)
                effectiveSVMult = Math.Clamp(effectiveSVMult, 0.1, 10);

            CachedSliderSpeed =
                100 * effectiveSVMult * beatmap.DifficultySettings.sliderMultiplier / msPerBeat;

            return CachedSliderSpeed.GetValueOrDefault();
        }

        /// <summary> Returns the duration of the curve (i.e. from edge to edge), ignoring reverses. </summary>
        public double GetCurveDuration()
        {
            if (CachedCurveDuration != null)
                return CachedCurveDuration.GetValueOrDefault();

            CachedCurveDuration = PixelLength / GetSliderSpeed(time);

            return CachedCurveDuration.GetValueOrDefault();
        }

        /// <summary> Returns the sampleset on the head of the slider, optionally prioritizing the addition. </summary>
        public new HitSample.SamplesetType GetStartSampleset(bool additionOverrides = false)
        {
            if (additionOverrides && StartAddition != HitSample.SamplesetType.Auto)
                return StartAddition;

            // Inherits from timing line if auto.
            if (StartSampleset == HitSample.SamplesetType.Auto)
                return beatmap.GetTimingLine(time, true)?.Sampleset ?? HitSample.SamplesetType.Auto;

            return StartSampleset;
        }

        /// <summary> Returns the sampleset at a given reverse (starting from 0), optionally prioritizing the addition. </summary>
        public HitSample.SamplesetType GetReverseSampleset(
            int reverseIndex,
            bool additionOverrides = false
        )
        {
            var theoreticalStart = time - beatmap.GetTheoreticalUnsnap(time);
            double actualTime = Timestamp.Round(
                theoreticalStart + GetCurveDuration() * (reverseIndex + 1)
            );

            // Reverse additions and samplesets do not exist in file version 7 and below, hence ElementAtOrDefault.
            if (
                additionOverrides
                && ReverseAdditions.ElementAtOrDefault(reverseIndex) != HitSample.SamplesetType.Auto
            )
                return ReverseAdditions.ElementAt(reverseIndex);

            if (ReverseSamplesets.ElementAtOrDefault(reverseIndex) == HitSample.SamplesetType.Auto)
                return beatmap.GetTimingLine(actualTime, true)?.Sampleset
                    ?? HitSample.SamplesetType.Auto;

            return ReverseSamplesets.ElementAt(reverseIndex);
        }

        /// <summary> Returns the sampleset on the tail of the slider, optionally prioritizing the addition. </summary>
        public new HitSample.SamplesetType GetEndSampleset(bool additionOverrides = false)
        {
            if (additionOverrides && EndAddition != HitSample.SamplesetType.Auto)
                return EndAddition;

            if (EndSampleset == HitSample.SamplesetType.Auto)
                return beatmap.GetTimingLine(EndTime, true)?.Sampleset
                    ?? HitSample.SamplesetType.Auto;

            return EndSampleset;
        }

        /// <summary> Returns how far along the curve a given point of time is (from 0 to 1), accounting for reverses. </summary>
        public double GetCurveFraction(double time)
        {
            var division = (time - this.time) / GetCurveDuration();
            var fraction = division - Math.Floor(division);

            if ((Math.Floor(division) % 2).AlmostEqual(1))
                fraction = 1 - fraction;

            return fraction;
        }

        /// <summary> Returns the length of the curve in px. </summary>
        public double GetCurveLength()
        {
            if (CachedCurveLength != null)
                return CachedCurveLength.GetValueOrDefault();

            CachedCurveLength = GetCurveDuration() * GetSliderSpeed(time);

            return CachedCurveLength.GetValueOrDefault();
        }

        /// <summary>
        ///     Returns the points in time for all ticks of the slider in chronological order, with decimal
        ///     accuracy. Where they go is left to the game's own tick placement, which every mode shares.
        /// </summary>
        public List<double> GetSliderTickTimes()
        {
            var timingLine = beatmap.GetTimingLine<UninheritedLine>(time);
            if (timingLine == null)
            {
                throw new InvalidBeatmapDataException(
                    $"No uninherited timing line found at time for slider starting at {time}."
                );
            }

            var speed = GetSliderSpeed(time);

            // Before file format 8, slider velocity doesn't change the distance between ticks.
            var scoringDistance =
                beatmap.FileFormatVersion < 8
                    ? 100d * beatmap.DifficultySettings.sliderMultiplier
                    : speed * timingLine.msPerBeat;

            var tickDistance = scoringDistance / beatmap.DifficultySettings.sliderTickRate;

            if (
                PixelLength <= 0
                || !(tickDistance > 0)
                || PixelLength / tickDistance * EdgeAmount > MaxTicks
                || beatmap.GetSliderVelocityLine(time)?.GeneratesTicks == false
            )
                return [];

            return SliderEventGenerator
                .Generate(time, GetCurveDuration(), speed, tickDistance, PixelLength, EdgeAmount)
                .Where(sliderEvent => sliderEvent.Type == SliderEventType.Tick)
                .Select(sliderEvent => sliderEvent.Time)
                .Order()
                .ToList();
        }
    }
}
