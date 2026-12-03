using System.Globalization;
using MapsetVerifier.Parser.Statics;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.ControlPoints;
using osu.Game.Rulesets.Objects.Legacy;
using osu.Game.Rulesets.Osu.Objects;

namespace MapsetVerifier.Parser.Settings
{
    public class DifficultySettings
    {
        public float approachRate;

        public float circleSize;

        /*
            HPDrainRate:6
            CircleSize:4.2
            OverallDifficulty:9
            ApproachRate:9.7
            SliderMultiplier:2.5
            SliderTickRate:2
         */
        // key:value

        public float hpDrain;
        public float overallDifficulty;

        public float sliderMultiplier;
        public float sliderTickRate;

        /// <summary> The settings as written, rather than limited to what the game plays. </summary>
        public Unlimited unlimited;

        public readonly record struct Unlimited(
            float HpDrain,
            float CircleSize,
            float OverallDifficulty,
            float ApproachRate
        );

        public DifficultySettings(string[] lines)
        {
            hpDrain = GetValue(lines, "HPDrainRate", 5, 0f, 10f);
            circleSize = GetValue(lines, "CircleSize", 5, 0f, 18f);
            overallDifficulty = GetValue(lines, "OverallDifficulty", 5, 0f, 10f);
            // Before file version 8, the overall difficulty was the approach rate as well.
            approachRate = GetValue(lines, "ApproachRate", overallDifficulty, 0f, 10f);

            unlimited = new Unlimited(
                GetValue(lines, "HPDrainRate") ?? hpDrain,
                GetValue(lines, "CircleSize") ?? circleSize,
                GetValue(lines, "OverallDifficulty") ?? overallDifficulty,
                GetValue(lines, "ApproachRate") ?? approachRate
            );

            sliderMultiplier = GetValue(lines, "SliderMultiplier", 1.4f, 0.4f, 3.6f);
            sliderTickRate = GetValue(lines, "SliderTickRate", 1, 0.5f, 8f);
        }

        private static float GetValue(
            string[] lines,
            string key,
            float defaultValue,
            float min,
            float max
        ) => GetValue(lines, key) is { } value ? Math.Clamp(value, min, max) : defaultValue;

        private static float? GetValue(string[] lines, string key) =>
            ParserStatic.GetValue(lines, key) is { } value
                ? float.Parse(value, CultureInfo.InvariantCulture)
                : null;

        /// <summary> Returns the radius of a circle or slider from the circle size, as the game works it out. </summary>
        public float GetCircleRadius() => GetCircleRadius(circleSize);

        public static float GetCircleRadius(float circleSize) =>
            OsuHitObject.OBJECT_RADIUS
            * LegacyRulesetExtensions.CalculateScaleFromCircleSize(circleSize, applyFudge: true);

        /// <summary> Returns how long before its time an object appears, as the game works it out. </summary>
        public double GetApproachTime() => GameCircle().TimePreempt;

        /// <summary>
        ///     Returns how long before its time an object is fully opaque. Objects finish fading in at two thirds of
        ///     the approach time in osu!stable, which is kept here rather than the fixed 400 ms fade in of osu!lazer.
        /// </summary>
        public double GetOpaqueTime() => GetApproachTime() / 3;

        private (float ApproachRate, HitCircle Circle)? gameCircle;

        // The game works out its timings when an object is given the difficulty settings.
        private HitCircle GameCircle()
        {
            if (gameCircle is { } cached && cached.ApproachRate == approachRate)
                return cached.Circle;

            var circle = new HitCircle();
            circle.ApplyDefaults(
                new ControlPointInfo(),
                new BeatmapDifficulty { ApproachRate = approachRate }
            );
            gameCircle = (approachRate, circle);

            return circle;
        }
    }
}
