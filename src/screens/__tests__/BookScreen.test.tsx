import { fireEvent, render } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import BookScreen from '../BookScreen';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('../../db/database', () => ({
  getBookById: () => ({ id: 1, title: 'Test book', author: 'Test author' }),
  getSessionsByBookId: () => [],
}));
jest.mock('../../services/bookBackup', () => ({ exportBook: jest.fn() }));
jest.mock('../../services/extract', () => ({}));
jest.mock('../../services/googleBooks', () => ({}));
jest.mock('../../services/matchBook', () => ({}));
jest.mock('../../hooks/useRecording', () => {
  const recording = { state: 'idle', durationMs: 0, start: jest.fn(), stop: jest.fn(), cleanup: jest.fn() };
  return { useRecording: () => recording };
});
jest.mock('../../hooks/useVoiceCapture', () => {
  const capture = { state: 'idle', durationMs: 0, start: jest.fn(), stop: jest.fn() };
  return { useVoiceCapture: () => capture };
});
jest.mock('../../contexts/FabController', () => {
  const setConfig = jest.fn();
  return { useSetFabConfig: () => setConfig };
});

function renderBook() {
  return render(<BookScreen navigation={{ goBack: jest.fn() } as any}
    route={{ key: 'book', name: 'Book', params: { bookId: 1 } }} />);
}

it('hands off at the boundary in both directions without changing scroll geometry or scrolling itself', () => {
  const screen = renderBook();
  const scroll = screen.UNSAFE_getByType(ScrollView);
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
  fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 700 } } });
  const contentStyle = scroll.props.contentContainerStyle;
  const scrollStyle = scroll.props.style;

  // Repeated equality and fractional offsets exercise the exact switching edge.
  for (const [offset, compact] of [
    [0, false], [75, false], [108.9, false], [109, true],
    [109, true], [110, true], [109, true], [108.9, false],
    [108.9, false], [109, true], [0, false], [-20, false],
  ] as const) {
    fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: offset } } });
    const title = screen.getByText('Test book');
    expect(title.props.numberOfLines === 1).toBe(compact);
    expect(scroll.props.contentContainerStyle).toEqual(contentStyle);
    expect(scroll.props.style).toEqual(scrollStyle);
  }
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
});

it('can collapse with no notes and tapping the compact title scrolls back to the hero', () => {
  const screen = renderBook();
  const scroll = screen.UNSAFE_getByType(ScrollView);
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
  fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 700 } } });
  expect(scroll.props.contentContainerStyle).toEqual(expect.arrayContaining([
    expect.objectContaining({ minHeight: 833 }),
  ]));
  fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 133 } } });
  fireEvent.press(screen.getByRole('button', { name: 'Expand book header' }));
  expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  scrollTo.mockRestore();
});
