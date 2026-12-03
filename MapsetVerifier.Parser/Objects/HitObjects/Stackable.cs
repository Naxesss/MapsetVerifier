using System.Numerics;
using osu.Game.Rulesets.Objects.Legacy;

namespace MapsetVerifier.Parser.Objects.HitObjects
{
    public class Stackable : HitObject
    {
        public int stackIndex;

        protected Stackable(string[] args, Beatmap beatmap)
            : base(args, beatmap) { }

        public Vector2 UnstackedPosition => base.Position;
        public override Vector2 Position => GetStackedPosition(base.Position);

        private Vector2 GetStackedPosition(Vector2 position) =>
            new(position.X + GetStackOffset(), position.Y + GetStackOffset());

        /// <summary> How far each stacked object moves up and left, as the game works it out. </summary>
        private float GetStackOffset() =>
            stackIndex
            * LegacyRulesetExtensions.CalculateScaleFromCircleSize(
                beatmap.DifficultySettings.circleSize,
                applyFudge: true
            )
            * -6.4f;
    }
}
