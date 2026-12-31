import { fireEvent, render } from '@testing-library/react-native';
import { Image } from 'react-native';
import BookCover from '../BookCover';

test('broken cover falls back and a replacement URL can load without cropping', () => {
  const props = { style: { width: 80, height: 120 }, placeholderStyle: { width: 80, height: 120 } };
  const view = render(<BookCover uri="https://broken" {...props} />);
  const oldImage = view.UNSAFE_getByType(Image);
  expect(oldImage.props.resizeMode).toBe('contain');
  fireEvent(oldImage, 'error', { nativeEvent: { error: '404' } });
  expect(view.getByLabelText('Cover unavailable')).toBeTruthy();
  view.rerender(<BookCover uri="https://replacement" {...props} />);
  expect(view.UNSAFE_getByType(Image).props.source.uri).toBe('https://replacement');
  fireEvent(oldImage, 'error', { nativeEvent: { error: 'late error' } });
  expect(view.UNSAFE_getByType(Image).props.source.uri).toBe('https://replacement');
});
