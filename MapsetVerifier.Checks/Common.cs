using MapsetVerifier.Framework.Objects;
using MapsetVerifier.Framework.Objects.Resources;
using MapsetVerifier.Parser.Objects;
using MapsetVerifier.Parser.Statics;
using Serilog;

namespace MapsetVerifier.Checks
{
    public static class Common
    {
        public const string CHECK_MANUALLY_MESSAGE = ", so you'll need to check that manually.";

        public const string FILE_EXCEPTION_MESSAGE =
            "\"{0}\" couldn't be checked, so you'll need to do that manually.";

        public const double MS_EPSILON = 2d;

        /// <summary>
        /// Maximum allowed difference in time between two hit objects in milliseconds.
        /// </summary>
        public const double ROUNDING_ERROR_MARGIN = 0.000000001;

        public static IEnumerable<Issue> GetInconsistencies(
            BeatmapSet beatmapSet,
            Func<Beatmap, string?> consistencyCheck,
            IssueTemplate template
        )
        {
            var pairs = new List<KeyValuePair<Beatmap, string>>();

            foreach (var beatmap in beatmapSet.Beatmaps)
            {
                var result = consistencyCheck(beatmap);
                if (result != null)
                {
                    pairs.Add(new KeyValuePair<Beatmap, string>(beatmap, result));
                }
            }

            var groups = pairs
                .GroupBy(pair => pair.Value)
                .Select(group => new KeyValuePair<string, IEnumerable<Beatmap>>(
                    group.Key,
                    group.Select(pair => pair.Key)
                ))
                .ToList();

            if (groups.Count <= 1)
                yield break;

            foreach (var (key, value) in groups)
            {
                var message = key + " : " + string.Join(" ", value);

                yield return new Issue(template, null, message);
            }
        }

        public static IEnumerable<Issue> GetTagOsuIssues(
            BeatmapSet beatmapSet,
            Func<String, IssueTemplate> getTemplate,
            Func<Beatmap, IEnumerable<string?>> beatmapFunc,
            Func<string, MediaFile?> readFunc,
            Func<TagFile, List<Issue>> successFunc
        )
        {
            var tagFiles = GetTagOsuFiles(beatmapSet, beatmapFunc, readFunc);

            foreach (var tagFile in tagFiles)
            {
                if (tagFile.file == null)
                {
                    yield return new Issue(
                        getTemplate(tagFile.templateName),
                        null,
                        tagFile.templateArgs[0]
                    );
                }
                else
                {
                    foreach (var issue in successFunc(tagFile))
                        yield return issue;
                }
            }
        }

        public static IEnumerable<Issue> GetTagOsbIssues(
            BeatmapSet beatmapSet,
            Func<Osb, IEnumerable<string?>> osbFunc,
            Func<string, IssueTemplate> templateFunc,
            Func<string, MediaFile?> readFunc,
            Func<TagFile, List<Issue>> successFunc
        )
        {
            var tagFiles = GetTagOsbFiles(beatmapSet, osbFunc, readFunc);

            foreach (var tagFile in tagFiles)
                if (tagFile.file == null)
                {
                    var templateArgs = new List<object> { tagFile.templateArgs[0] };

                    if (tagFile.templateArgs.Length > 1)
                        templateArgs.Add(tagFile.templateArgs[1]);

                    yield return new Issue(
                        templateFunc(tagFile.templateName),
                        null,
                        templateArgs.ToArray()
                    );
                }
                else
                {
                    foreach (var issue in successFunc(tagFile))
                        yield return issue;
                }
        }

        /// <summary> Reads an image the same way as the overview does. Returns null if it can't be read. </summary>
        public static MediaFile? ReadImage(string filePath) =>
            ImageSize.Read(filePath) is { } size
                ? new MediaFile(filePath, size.Width, size.Height, false)
                : null;

        /// <summary> Reads a video the same way as the overview does. Returns null if it can't be read. </summary>
        public static MediaFile? ReadVideo(string filePath)
        {
            var metadata = VideoMetadataReader.Read(filePath);
            var hasPicture = metadata is { Width: > 0, Height: > 0 };

            return hasPicture || metadata.HasAudioTrack
                ? new MediaFile(filePath, metadata.Width, metadata.Height, metadata.HasAudioTrack)
                : null;
        }

        private static IEnumerable<TagFile> GetTagOsuFiles(
            BeatmapSet beatmapSet,
            Func<Beatmap, IEnumerable<string?>> beatmapFunc,
            Func<string, MediaFile?> readFunc
        )
        {
            var fileNames = new List<string>();

            foreach (var beatmap in beatmapSet.Beatmaps)
            {
                var fileNameList = beatmapFunc(beatmap);

                foreach (var fileName in fileNameList)
                    if (fileName != null && !fileNames.Contains(fileName))
                        fileNames.Add(fileName);
            }

            return GetTagFiles(beatmapSet, fileNames, readFunc);
        }

        private static IEnumerable<TagFile> GetTagOsbFiles(
            BeatmapSet beatmapSet,
            Func<Osb, IEnumerable<string?>> osbFunc,
            Func<string, MediaFile?> readFunc
        )
        {
            var fileNames = new List<string>();

            if (beatmapSet.Osb == null)
                return GetTagFiles(beatmapSet, fileNames, readFunc);

            var fileNameList = osbFunc(beatmapSet.Osb);

            foreach (var fileName in fileNameList)
                if (fileName != null && !fileNames.Contains(fileName))
                    fileNames.Add(fileName);

            return GetTagFiles(beatmapSet, fileNames, readFunc);
        }

        private static IEnumerable<TagFile> GetTagFiles(
            BeatmapSet beatmapSet,
            List<string> fileNames,
            Func<string, MediaFile?> readFunc
        )
        {
            foreach (var fileName in fileNames)
            {
                MediaFile? file = null;
                var errorTemplate = "";
                var arguments = new List<object> { fileName };

                if (fileName.StartsWith(".."))
                {
                    errorTemplate = "Leaves Folder";
                }
                else
                {
                    string[] files;

                    try
                    {
                        files = Directory.GetFiles(
                            beatmapSet.SongPath,
                            fileName + (fileName.Contains(".") ? "" : ".*")
                        );
                    }
                    catch (DirectoryNotFoundException)
                    {
                        files = [];
                    }

                    if (files.Length > 0)
                    {
                        try
                        {
                            file = readFunc(files[0]);
                        }
                        catch (Exception exception)
                        {
                            Log.Error(exception, "Could not read file {FilePath}", files[0]);
                            errorTemplate = "Exception";
                        }

                        if (file == null)
                            errorTemplate = "Exception";
                    }
                    else
                        errorTemplate = "Missing";
                }

                yield return new TagFile(file, errorTemplate, arguments.ToArray());
            }
        }

        /// <summary>
        ///     Collects the usage data of the given hit sound, as well as the timestamp where it's
        ///     been most frequently used.
        /// </summary>
        public static void CollectHitSoundFrequency(
            BeatmapSet beatmapSet,
            string hsFileName,
            double scoreThreshold,
            out string? mostFrequentTimestamp,
            out Dictionary<Beatmap, int> useData
        )
        {
            useData = new Dictionary<Beatmap, int>();
            double highestFrequencyScore = 0;
            mostFrequentTimestamp = null;

            foreach (var beatmap in beatmapSet.Beatmaps)
            {
                useData[beatmap] = 0;
                double frequencyScore = 0;
                var prevTime = beatmap.HitObjects.FirstOrDefault()?.time ?? 0;

                foreach (var hitObject in beatmap.HitObjects)
                {
                    if (!hitObject.usedHitSamples.Any(sample => sample.SameFileName(hsFileName)))
                        continue;

                    ++useData[beatmap];
                    frequencyScore += beatmap.GeneralSettings.mode == Beatmap.Mode.Mania ? 0.5 : 1;

                    var deltaTime = hitObject.time - prevTime;
                    var mult = Math.Pow(0.8, 1 / 1000d * deltaTime);
                    frequencyScore *= mult;
                    prevTime = hitObject.time;

                    if (!(highestFrequencyScore < frequencyScore))
                        continue;

                    if (frequencyScore >= scoreThreshold)
                        mostFrequentTimestamp = $"{Timestamp.Get(hitObject)} in {beatmap}";

                    highestFrequencyScore = frequencyScore;
                }
            }
        }

        /// <summary> Returns the beatmap in the given beatmapset which most commonly uses some hit sound. </summary>
        public static Beatmap? GetBeatmapCommonlyUsedIn(
            BeatmapSet beatmapSet,
            Dictionary<Beatmap, int> useData,
            double commonUsageThreshold
        )
        {
            double mostUses = 0;
            Beatmap? mapMostCommonlyUsedIn = null;

            foreach (var beatmap in beatmapSet.Beatmaps)
            {
                if (
                    !IsHitSoundCommonlyUsed(beatmap, useData[beatmap], commonUsageThreshold)
                    || !(mostUses < useData[beatmap])
                )
                    // Not commonly used here, so skip.
                    continue;

                mapMostCommonlyUsedIn = beatmap;
                mostUses = useData[beatmap];
            }

            return mapMostCommonlyUsedIn;
        }

        /// <summary> Returns whether the drain time to use ratio exceeds the common usage threshold. </summary>
        private static bool IsHitSoundCommonlyUsed(
            Beatmap beatmap,
            double uses,
            double commonUsageThreshold
        )
        {
            if (uses == 0)
                return false;

            // Mania can have multiple objects per moment in time, so we arbitrarily divide its usage by 2.
            if (beatmap.GeneralSettings.mode == Beatmap.Mode.Mania)
                uses /= 2f;

            var mean = beatmap.GetDrainTime(beatmap.GeneralSettings.mode) / uses;

            return mean <= commonUsageThreshold;
        }

        /// <summary> What checks need to know about an image or video. The size is 0 for sound alone. </summary>
        public sealed record MediaFile(string Path, int Width, int Height, bool HasAudioTrack);

        public readonly struct TagFile(MediaFile? file, string templateName, object[] templateArgs)
        {
            /// <summary> Null if the file is missing or can't be read, see the template name for which. </summary>
            public readonly MediaFile? file = file;
            public readonly string templateName = templateName;
            public readonly object[] templateArgs = templateArgs;
        }
    }
}
