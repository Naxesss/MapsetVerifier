using MapsetVerifier.Framework.Objects.Resources;

namespace MapsetVerifier.Checks.Utils;

public static class HitSoundUtils
{
    /// <summary> The size in bytes of the blank.wav which osu provides for silent hit sounds. </summary>
    public const long BlankFileSize = 44;

    private const float SilenceThreshold = 0.01f;

    /// <summary> Returns whether nothing can be heard in the given hit sound file. Throws if it can't be read. </summary>
    public static bool IsSilent(string path)
    {
        var length = new FileInfo(path).Length;

        // The game can't load 0-byte files, so these don't silence anything. They're reported by CheckZeroBytes.
        if (length == 0)
            return false;

        return length == BlankFileSize
            || AudioFileCache
                .GetPeaks(path)
                .All(channels => channels.All(level => Math.Abs(level) < SilenceThreshold));
    }
}
