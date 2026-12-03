using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Framework.Objects.Attributes;
using MapsetVerifier.Framework.Objects.Metadata;
using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.HitObjects;
using MapsetVerifier.Parser.Statics;

namespace MapsetVerifier.Checks.Standard.Spread
{
    [Check]
    public class CheckHardRockPerfectStacks : BeatmapCheck
    {
        private sealed class IssueCandidate
        {
            public required HitObject FirstHitObject { get; init; }
            public required HitObject SecondHitObject { get; init; }
            public required int DifficultyIndex { get; init; }
            public required bool IsPerfect { get; init; }
            public string? DistanceText { get; init; }
            public int? RequiredStackLeniency { get; init; }
            public string TemplateName => IsPerfect ? "Warning" : "Failed Stack";
        }

        public override CheckMetadata GetMetadata() =>
            new BeatmapCheckMetadata
            {
                Modes = [Beatmap.Mode.Standard],
                Category = "Spread",
                Message = "Perfect stacks too close in time with Hard Rock applied.",
                Author = "Greaper",
            };

        public override Dictionary<string, IssueTemplate> GetTemplates() =>
            new()
            {
                {
                    "Failed Stack",
                    new IssueTemplate(
                        Issue.Level.Minor,
                        "{0} Failed stack with Hard Rock applied, objects are {1} px apart, which is basically a perfect stack.",
                        "timestamp -",
                        "gap"
                    ).WithCause(
                        "Two objects are not perfectly overlapping, but with Hard Rock-adjusted CS they are within 1/14th of a circle radius of one another."
                    )
                },
                {
                    "Warning",
                    new IssueTemplate(
                        Issue.Level.Minor,
                        "{0} Perfect stack with Hard Rock applied, stack leniency should be at least {1}.",
                        "timestamp -",
                        "stack leniency"
                    ).WithCause("Two objects overlap perfectly with Hard Rock-adjusted AR and CS.")
                },
            };

        public override IEnumerable<Issue> GetIssues(Beatmap beatmap)
        {
            // Where the game puts everything with Hard Rock, mirrored and stacked with its own circle size and approach rate.
            var placements = HardRock.GetPlacements(beatmap);
            if (placements.Count == 0)
                yield break;

            double[] snapping = [1, 1, 0.5, 0.25];
            var candidates = new List<IssueCandidate>();
            var hitObjectCount = beatmap.HitObjects.Count;

            for (var i = 0; i < hitObjectCount - 1; ++i)
            for (var j = i + 1; j < hitObjectCount; ++j)
            {
                var hitObject = beatmap.HitObjects[i];
                var otherHitObject = beatmap.HitObjects[j];
                var timeDifference = otherHitObject.time - hitObject.time;

                if (hitObject is Spinner || otherHitObject is Spinner)
                    break;

                if (timeDifference >= snapping[0] * 60000 / 160d)
                    break;

                // If stack is already perfect in original diff, it's guaranteed to be perfect on HR as well without inconsistencies
                if (hitObject.Position == otherHitObject.Position)
                    continue;

                var difficultyIndex = GetHighestApplicableDifficultyIndex(timeDifference, snapping);
                if (difficultyIndex == null)
                    continue;

                if (
                    !placements.TryGetValue(hitObject, out var placement)
                    || !placements.TryGetValue(otherHitObject, out var otherPlacement)
                )
                    continue;

                if (placement.Position == otherPlacement.Position)
                {
                    candidates.Add(
                        new IssueCandidate
                        {
                            FirstHitObject = hitObject,
                            SecondHitObject = otherHitObject,
                            DifficultyIndex = difficultyIndex.Value,
                            IsPerfect = true,
                            RequiredStackLeniency = (int)
                                Math.Ceiling(timeDifference / (placement.ApproachTime * 0.1)),
                        }
                    );

                    continue;
                }

                var distance = (placement.Position - otherPlacement.Position).Length();
                if (distance > placement.Radius / 14)
                    continue;

                candidates.Add(
                    new IssueCandidate
                    {
                        FirstHitObject = hitObject,
                        SecondHitObject = otherHitObject,
                        DifficultyIndex = difficultyIndex.Value,
                        IsPerfect = false,
                        DistanceText = $"{distance:0.##}",
                    }
                );
            }

            foreach (var group in GetIssueGroups(candidates))
            {
                var bestCandidate = group
                    .OrderByDescending(candidate => candidate.IsPerfect)
                    .ThenByDescending(candidate => candidate.DifficultyIndex)
                    .ThenByDescending(candidate => candidate.RequiredStackLeniency ?? int.MinValue)
                    .ThenBy(candidate => ParseDistance(candidate.DistanceText))
                    .First();

                var timestampHitObjects = group
                    .SelectMany(candidate =>
                        new[] { candidate.FirstHitObject, candidate.SecondHitObject }
                    )
                    .Distinct()
                    .OrderBy(hitObject => hitObject.time)
                    .ToArray();

                if (bestCandidate.IsPerfect)
                {
                    yield return new Issue(
                        GetTemplate(bestCandidate.TemplateName),
                        beatmap,
                        Timestamp.Get(timestampHitObjects),
                        bestCandidate.RequiredStackLeniency
                    );

                    continue;
                }

                yield return new Issue(
                    GetTemplate(bestCandidate.TemplateName),
                    beatmap,
                    Timestamp.Get(timestampHitObjects),
                    bestCandidate.DistanceText
                );
            }
        }

        private static int? GetHighestApplicableDifficultyIndex(
            double timeDifference,
            IReadOnlyList<double> snapping
        )
        {
            for (var diffIndex = snapping.Count - 1; diffIndex >= 0; --diffIndex)
            {
                var timeGap = snapping[diffIndex] * 60000 / 160d;
                if (timeDifference < timeGap)
                    return diffIndex;
            }

            return null;
        }

        private static float ParseDistance(string? distanceText) =>
            float.TryParse(distanceText, out var distance) ? distance : float.MaxValue;

        private static IEnumerable<List<IssueCandidate>> GetIssueGroups(
            IReadOnlyList<IssueCandidate> candidates
        )
        {
            var adjacency = new Dictionary<HitObject, List<IssueCandidate>>();

            foreach (var candidate in candidates)
            {
                adjacency.TryAdd(candidate.FirstHitObject, []);
                adjacency.TryAdd(candidate.SecondHitObject, []);
                adjacency[candidate.FirstHitObject].Add(candidate);
                adjacency[candidate.SecondHitObject].Add(candidate);
            }

            var visitedCandidates = new HashSet<IssueCandidate>();

            foreach (var candidate in candidates)
            {
                if (!visitedCandidates.Add(candidate))
                    continue;

                var group = new List<IssueCandidate>();
                var queue = new Queue<IssueCandidate>();
                queue.Enqueue(candidate);

                while (queue.Count > 0)
                {
                    var current = queue.Dequeue();
                    group.Add(current);

                    foreach (
                        var connected in adjacency[current.FirstHitObject]
                            .Concat(adjacency[current.SecondHitObject])
                    )
                        if (visitedCandidates.Add(connected))
                            queue.Enqueue(connected);
                }

                yield return group;
            }
        }
    }
}
