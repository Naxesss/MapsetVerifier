using MapsetVerifier.Checks.Utils;
using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Framework.Objects.Attributes;
using MapsetVerifier.Framework.Objects.Metadata;
using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Objects.HitObjects;
using MapsetVerifier.Parser.Statics;
using MapsetVerifier.RankingCriteria;
using Serilog;

namespace MapsetVerifier.Checks.AllModes.HitSounds
{
    [Check]
    public class CheckSilentObjects : GeneralCheck
    {
        public override CheckMetadata GetMetadata() =>
            new()
            {
                Category = "Hit Sounds",
                Message = "Objects only playing silent hit sounds.",
                Author = "Greaper",

                Documentation = new Dictionary<string, string>
                {
                    {
                        "Purpose",
                        @"
                        Ensuring that silent hit sound files don't leave objects without any feedback."
                    },
                    {
                        "Reasoning",
                        @"
                        All active hit objects (i.e. circles, slider heads, and starts of hold notes) should provide some feedback 
                        so that players can hear if they're clicking too early or late. A silent hit sound file mutes these just like 
                        a low volume does, but is much harder to notice, since the volume looks normal in the editor.

                        Slider reverses are included as well, since they're generally done on sound cues.

                        Silent files are fine as long as something else can be heard on the object, for example a whistle or clap. 
                        Slider ends and slider ticks are left out, as these are often silenced intentionally."
                    },
                },
            };

        public override Dictionary<string, IssueTemplate> GetTemplates() =>
            new()
            {
                {
                    "Clicked",
                    new IssueTemplate(
                        Issue.Level.Warning,
                        "\"{0}\" is silent, make sure this is intended. Players get no feedback when clicking {1}, e.g. {2} in {3}.",
                        "path",
                        "amount of objects in difficulties",
                        "timestamp",
                        "beatmap"
                    )
                        .WithCause(
                            "A circle, slider head or hold note start only plays silent hit sound files, while its volume is above 10%."
                        )
                        .WithRule(RC.General.Audio_HitsoundsAudible)
                        .WithRule(RC.Osu.ActivelyClickedPartsObjectsLeast)
                },
                {
                    "Reverse",
                    new IssueTemplate(
                        Issue.Level.Warning,
                        "\"{0}\" is silent, make sure this is intended. Nothing is heard on the reverses of {1}, e.g. {2} in {3}, ensure there is no distinct sound there in the song.",
                        "path",
                        "amount of sliders in difficulties",
                        "timestamp",
                        "beatmap"
                    )
                        .WithCause(
                            "A slider reverse only plays silent hit sound files, while its volume is above 10%."
                        )
                        .WithRule(RC.Osu.SpinnerEndsSliderEndsSlider)
                },
                {
                    "Clicked and Reverse",
                    new IssueTemplate(
                        Issue.Level.Warning,
                        "\"{0}\" is silent, make sure this is intended. Players get no feedback when clicking {1}, e.g. {2} in {3}. Nothing is heard on the reverses of {4} either.",
                        "path",
                        "amount of objects in difficulties",
                        "timestamp",
                        "beatmap",
                        "amount of sliders in difficulties"
                    )
                        .WithCause(
                            "The same silent hit sound file leaves both clicked objects and slider reverses without any sound."
                        )
                        .WithRule(RC.General.Audio_HitsoundsAudible)
                        .WithRule(RC.Osu.ActivelyClickedPartsObjectsLeast)
                        .WithRule(RC.Osu.SpinnerEndsSliderEndsSlider)
                },
            };

        public override IEnumerable<Issue> GetIssues(BeatmapSet beatmapSet)
        {
            var silentFiles = beatmapSet
                .HitSoundFiles.Where(file => IsSilent(Path.Combine(beatmapSet.SongPath, file)))
                .ToList();

            if (silentFiles.Count == 0)
                yield break;

            var silentFileByName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            foreach (var file in silentFiles)
            {
                var name = GetName(file);

                // Objects can give the folder of their file as well.
                silentFileByName[name] = file;
                silentFileByName[PathStatic.CutPath(name)] = file;
            }

            var usesByFile = silentFiles.ToDictionary(
                file => file,
                _ => new List<(HitObject HitObject, double Time)>()
            );

            foreach (var beatmap in beatmapSet.Beatmaps)
            foreach (var hitObject in beatmap.HitObjects)
            {
                foreach (var (time, names) in GetParts(hitObject))
                {
                    var files = GetSilentFiles(names, silentFileByName);

                    // Already reported by the check for low volume.
                    if (files.Count == 0 || CheckMuted.IsLowVolume(hitObject, time))
                        continue;

                    foreach (var file in files.Distinct())
                        usesByFile[file].Add((hitObject, time));
                }
            }

            foreach (var file in silentFiles)
            {
                var clicked = usesByFile[file]
                    .Where(use => use.Time.Equals(use.HitObject.time))
                    .ToList();
                var reverses = usesByFile[file].Except(clicked).ToList();

                if (clicked.Count > 0)
                {
                    var example = clicked[0].HitObject;
                    var arguments = new List<object>
                    {
                        file,
                        GetAmounts(clicked, "object"),
                        Timestamp.Get(example),
                        example.beatmap,
                    };

                    if (reverses.Count > 0)
                        arguments.Add(GetAmounts(reverses, "slider"));

                    yield return new Issue(
                        GetTemplate(reverses.Count > 0 ? "Clicked and Reverse" : "Clicked"),
                        null,
                        arguments.ToArray()
                    );
                }
                else if (reverses.Count > 0)
                {
                    yield return new Issue(
                        GetTemplate("Reverse"),
                        null,
                        file,
                        GetAmounts(reverses, "slider"),
                        Timestamp.Get(reverses[0].Time),
                        reverses[0].HitObject.beatmap
                    );
                }
            }
        }

        /// <summary> Returns how many different objects are used in each difficulty, e.g. "2 sliders in [Hard]". </summary>
        private static string GetAmounts(
            IEnumerable<(HitObject HitObject, double Time)> uses,
            string name
        ) =>
            string.Join(
                ", ",
                uses.Select(use => use.HitObject)
                    .Distinct()
                    .GroupBy(hitObject => hitObject.beatmap)
                    .Select(group =>
                        $"{group.Count()} {name}{(group.Count() == 1 ? "" : "s")} in {group.Key}"
                    )
            );

        private static bool IsSilent(string path)
        {
            try
            {
                return HitSoundUtils.IsSilent(path);
            }
            catch (Exception exception)
            {
                // Files which can't be read are already reported by CheckSilentHitSounds.
                Log.Error(exception, "Couldn't check hit sound file");

                return false;
            }
        }

        /// <summary>
        ///     Returns the clicked part and any reverses of the object, with the names of the files each of them plays.
        ///     A name is null if the sound comes from the skin of the player.
        /// </summary>
        private static IEnumerable<(double Time, List<string?> Names)> GetParts(HitObject hitObject)
        {
            var isTaiko = hitObject.beatmap.GeneralSettings.mode == Beatmap.Mode.Taiko;

            // Drum rolls and swells in taiko have no single hit which needs feedback.
            if (hitObject is Spinner || (isTaiko && hitObject is not Circle))
                yield break;

            // A file on the object itself replaces everything else.
            if (!string.IsNullOrEmpty(hitObject.filename))
            {
                yield return (hitObject.time, [GetName(hitObject.filename)]);

                yield break;
            }

            if (isTaiko)
            {
                // The drum always plays a normal or clap, on top of which big notes play their own sound.
                var isKat =
                    hitObject.HasHitSound(HitObject.HitSounds.Clap)
                    || hitObject.HasHitSound(HitObject.HitSounds.Whistle);
                var otherColour = isKat ? HitObject.HitSounds.Normal : HitObject.HitSounds.Clap;

                yield return (
                    hitObject.time,
                    hitObject
                        .usedHitSamples.Where(sample => sample.HitSound != otherColour)
                        .Select(GetName)
                        .ToList()
                );

                yield break;
            }

            var edges = hitObject
                .usedHitSamples.Where(sample =>
                    !sample.Taiko && sample.HitSource == HitSample.HitSourceType.Edge
                )
                .GroupBy(sample => sample.Time);

            foreach (var edge in edges)
            {
                var isTail =
                    hitObject is Slider slider
                    && !edge.Key.Equals(hitObject.time)
                    && edge.Key.Equals(slider.EndTime);

                if (!isTail)
                    yield return (edge.Key, edge.Select(GetName).ToList());
            }
        }

        /// <summary> Returns the played files if all of them are silent, otherwise nothing. </summary>
        private static List<string> GetSilentFiles(
            List<string?> names,
            Dictionary<string, string> silentFileByName
        )
        {
            var files = new List<string>();

            foreach (var name in names)
            {
                if (name == null || !silentFileByName.TryGetValue(name, out var file))
                    return [];

                files.Add(file);
            }

            return files;
        }

        /// <summary> Custom index 0 never uses the files of the beatmapset. </summary>
        private static string? GetName(HitSample sample) =>
            sample.CustomIndex == 0 ? null : sample.GetFileName();

        /// <summary> Returns the path up to the first dot of its file name. </summary>
        private static string GetName(string path)
        {
            var dotIndex = path.IndexOf('.', path.LastIndexOf('/') + 1);

            return dotIndex < 0 ? path : path[..dotIndex];
        }
    }
}
