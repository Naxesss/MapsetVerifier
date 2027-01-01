using System.Drawing;
using SkiaSharp;

namespace MapsetVerifier.Framework.Objects.Resources
{
    public static class ImageSize
    {
        /// <summary> Returns the size of the image at the given path, or null if it's missing or can't be read. </summary>
        public static Size? Read(string filePath)
        {
            if (!File.Exists(filePath))
                return null;

            try
            {
                var abstraction = new FileAbstraction(filePath);

                using (abstraction.ReadStream)
                {
                    var properties = abstraction.GetTagFile()?.Properties;

                    return properties is { PhotoWidth: > 0, PhotoHeight: > 0 }
                        ? new Size(properties.PhotoWidth, properties.PhotoHeight)
                        : ReadFromDecoder(abstraction.ReadStream);
                }
            }
            catch (Exception exception)
                when (exception is IOException or UnauthorizedAccessException)
            {
                return null;
            }
        }

        /// <summary>
        ///     TagLib reads every tag in the image, so it gives up on images that are fine but have an odd tag,
        ///     and can't tell a bitmap from its content. The decoder only needs the header.
        /// </summary>
        private static Size? ReadFromDecoder(Stream stream)
        {
            stream.Position = 0;
            using var codec = SKCodec.Create(stream);

            return codec?.Info is { Width: > 0, Height: > 0 } info
                ? new Size(info.Width, info.Height)
                : null;
        }
    }
}
