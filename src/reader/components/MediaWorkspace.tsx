import { useReader } from "../store";
import { DocumentReader } from "./DocumentReader";
import { ImageGrid } from "./ImageGrid";
import { MusicList } from "./MusicList";
import { VideoList } from "./VideoList";

export function MediaWorkspace() {
  const theme = useReader((state) => state.theme);

  if (theme === "image") return <ImageGrid />;
  if (theme === "music") return <MusicList />;
  if (theme === "video") return <VideoList />;
  return <DocumentReader />;
}
