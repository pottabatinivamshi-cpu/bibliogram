import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

const SIZE = 400;

// Lets the user choose a photo, crops the centre square and shrinks it to 400×400 JPEG.
// Returns its base64 (ready for api.setAvatar), or null if they cancelled.
export async function pickAvatar(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
  if (picked.canceled || !picked.assets?.length) return null;
  const { uri, width, height } = picked.assets[0];

  const side = Math.min(width, height);
  const context = ImageManipulator.manipulate(uri)
    .crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side })
    .resize({ width: SIZE, height: SIZE });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.82, base64: true });
  return saved.base64 ?? null;
}
