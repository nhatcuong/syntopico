import { useState } from 'react';
import { Image, StyleProp, ImageStyle, View, ViewStyle } from 'react-native';

type Props = {
  uri?: string | null;
  style: StyleProp<ImageStyle>;
  placeholderStyle: StyleProp<ViewStyle>;
};

/** Keep the supplied cover's aspect ratio and the existing placeholder design. */
export default function BookCover({ uri, style, placeholderStyle }: Props) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  if (!uri || failedUri === uri) return <View style={placeholderStyle} accessibilityLabel="Cover unavailable" />;
  return <Image source={{ uri }} style={style} resizeMode="contain" onError={() => setFailedUri(uri)} />;
}
