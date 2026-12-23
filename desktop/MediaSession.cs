// Windows 10 1809+ media controls. Only attach to the current player on request.
// No sound or account data is read. Stop on EOF or when the track changes.
using System;
using System.Text;
using System.Web.Script.Serialization;
using Windows.Media.Control;

class MediaSession {
    static T Wait<T>(Windows.Foundation.IAsyncOperation<T> operation) {
        for (int i=0; i<400; i++) {
            if (operation.Status != Windows.Foundation.AsyncStatus.Started)
                return operation.GetResults();
            System.Threading.Thread.Sleep(10);
        }
        throw new TimeoutException();
    }

    static void Main() {
        Console.OutputEncoding = new UTF8Encoding(false);
        var json = new JavaScriptSerializer();
        try {
            var manager = Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
            var session = manager.GetCurrentSession();
            if (session == null) return;
            var song = Wait(session.TryGetMediaPropertiesAsync());
            if (song == null || String.IsNullOrWhiteSpace(song.Title)) return;
            string command = "read";
            int polls = 0;
            do {
                if (command != "read" || ++polls % 3 == 0) {
                    var current = Wait(session.TryGetMediaPropertiesAsync());
                    if (current == null || song.Title != current.Title || song.Artist != current.Artist) return;
                }
                bool ok = true;
                var timeline = session.GetTimelineProperties();
                if (command == "play") ok = Wait(session.TryPlayAsync());
                else if (command == "pause") ok = Wait(session.TryPauseAsync());
                else if (command.StartsWith("seek ")) {
                    int ms;
                    ok = Int32.TryParse(command.Substring(5),out ms) && ms >= 0 &&
                        ms <= timeline.EndTime.TotalMilliseconds &&
                        Wait(session.TryChangePlaybackPositionAsync(TimeSpan.FromMilliseconds(ms).Ticks));
                }
                var info = session.GetPlaybackInfo();
                timeline = session.GetTimelineProperties();
                bool playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                double position = timeline.Position.TotalSeconds;
                if (playing && timeline.LastUpdatedTime.Year > 2000)
                    position += Math.Max(0,(DateTimeOffset.UtcNow - timeline.LastUpdatedTime).TotalSeconds);
                Console.WriteLine(json.Serialize(new {
                    ok, title = song.Title, artist = song.Artist, playing,
                    duration = timeline.EndTime.TotalSeconds, position,
                    seek = info.Controls.IsPlaybackPositionEnabled
                }));
            } while ((command = Console.ReadLine()) != null);
        } catch (Exception) { Environment.ExitCode = 1; }
    }
}
