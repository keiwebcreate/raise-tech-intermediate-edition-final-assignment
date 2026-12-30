require "open3"
require "json"
require "tmpdir"
require "fileutils"

# 見本はプロセス内で種類ごとに1回作る。アプリの Inspector を使わず先に中身を検証する。
module VideoHelpers
  SAMPLES = {
    h264: { seconds: 2, brand: "isom", audio: true },
    iso5: { seconds: 2, brand: "iso5" },
    avc1: { seconds: 2, brand: "avc1" },
    metadata: { seconds: 2, brand: "isom", audio: true, metadata: true },
    silent: { seconds: 2, brand: "isom" },
    rotated: { seconds: 2, brand: "isom", audio: true, rotation: 90 },
    mpeg4: { seconds: 2, brand: "isom", codec: "mpeg4" },
    mov: { seconds: 2, brand: "qt  " },
    audio: { seconds: 2, brand: "isom", audio: true, video: false },
    boundary: { seconds: 140, brand: "isom" },
    long: { seconds: 141, brand: "isom" }
  }.freeze

  class << self
    def command(*args)
      out, err, status = Open3.capture3(*args)
      raise "見本のコマンド失敗: #{args.first}: #{err}" unless status.success?
      out
    end

    def probe(path)
      JSON.parse(command("ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", path))
    end

    def sample(kind)
      @samples ||= {}
      @samples[kind] ||= generate(kind)
    end

    def directory
      @directory ||= Dir.mktmpdir("hontomo-video-spec-")
    end

    def generate(kind)
      path = File.join(directory, "#{kind}.#{kind == :mov ? 'mov' : 'mp4'}")
      if kind == :truncated
        File.binwrite(path, File.binread(sample(:h264), 48))
        raise "切れた見本が元と同じ" unless File.size(path) < File.size(sample(:h264))
        return path
      end
      options = SAMPLES.fetch(kind)
      args = [ "ffmpeg", "-v", "error", "-nostdin", "-y" ]
      args += [ "-f", "lavfi", "-i", "color=c=red:s=64x64:r=1" ] unless options[:video] == false
      args += [ "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono" ] if options[:audio]
      args += [ "-t", options[:seconds].to_s ]
      args += [ "-c:v", options.fetch(:codec, "libx264"), "-pix_fmt", "yuv420p", "-threads", "1" ] unless options[:video] == false
      args += [ "-c:a", "aac" ] if options[:audio]
      args += [ "-metadata", "location=+35.6812+139.7671/", "-metadata", "title=SECRETPLACE" ] if options[:metadata]
      args += [ "-brand", options[:brand], path ]
      command(*args)
      if options[:rotation]
        rotated = "#{path}.rotated.mp4"
        command("ffmpeg", "-v", "error", "-nostdin", "-y", "-display_rotation:v:0", "90", "-i", path,
                "-c", "copy", rotated)
        FileUtils.mv(rotated, path)
      end
      validate!(path, options)
      path
    end

    def validate!(path, options)
      info = probe(path)
      format = info.fetch("format")
      raise "見本の長さが違う" unless (Float(format.fetch("duration")) - options[:seconds]).abs < 0.2
      raise "見本の brand が違う" unless format.fetch("tags").fetch("major_brand") == options[:brand]
      videos = info.fetch("streams").select { |stream| stream["codec_type"] == "video" }
      if options[:video] == false
        raise "音だけの見本に映像がある" unless videos.empty?
      else
        expected = options.fetch(:codec, "h264")
        raise "見本の映像が違う" unless videos.one? && videos.first.values_at("width", "height", "codec_name") == [ 64, 64, expected ]
        raise "見本が1fpsでない" unless videos.first["r_frame_rate"] == "1/1"
      end
      audio = info.fetch("streams").any? { |stream| stream["codec_type"] == "audio" }
      raise "見本の音の有無が違う" unless audio == !!options[:audio]
      bytes = File.binread(path)
      tags = format.fetch("tags")
      if options[:metadata]
        raise "見本に位置情報がない" unless tags["location"].to_s.include?("+35.6812+139.7671") && tags["title"] == "SECRETPLACE"
        # MP4 の位置情報は ISO 6709 文字列でなく loci atom の固定小数点にもなる。
        raise "見本のバイト列に位置情報がない" unless bytes.include?("loci") && bytes.include?("SECRETPLACE")
      else
        raise "見本に余分な位置情報がある" if tags.keys.any? { |key| key.include?("location") } || bytes.include?("SECRETPLACE")
      end
      if options[:rotation]
        rotation = videos.first.fetch("side_data_list", []).filter_map { |data| data["rotation"] }
        raise "見本に回転がない" unless rotation == [ options[:rotation] ]
      end
      info
    end

    def cleanup
      FileUtils.remove_entry(@directory) if @directory && File.directory?(@directory)
    end
  end

  def video_sample(kind = :h264)
    VideoHelpers.sample(kind)
  end

  def tmp_video_key(owner, letter = "a")
    "tmp/#{owner.id}/#{letter * 32}.mp4"
  end
end

at_exit { VideoHelpers.cleanup }

if defined?(RSpec)
  RSpec.configure { |config| config.include VideoHelpers }
end
