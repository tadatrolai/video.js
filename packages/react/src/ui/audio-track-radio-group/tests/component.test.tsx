import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerI18n, resetI18nRegistry } from '@videojs/core/i18n';
import type { MediaAudioTrack, MediaAudioTrackState } from '@videojs/media';
import { createStore, flush } from '@videojs/store';
import { createRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { AudioTrackRadioGroup } from '..';
import { I18nProvider } from '../../../i18n';
import { PlayerContextProvider, type PlayerContextValue } from '../../../player/context';
import { createPlayerWrapper } from '../../../testing/mocks';
import { Menu } from '../../menu';
import { useMenuOptionState } from '../../menu/context';

afterEach(() => {
  resetI18nRegistry();
  cleanup();
});

const defaultAudioTrackList: MediaAudioTrack[] = [
  { id: '0', kind: 'main', label: 'English', language: 'en', enabled: true },
  { id: '1', kind: 'alternative', label: 'Spanish', language: 'es', enabled: false },
];

function renderAudioTrackRadioGroup({
  audioTrackList = defaultAudioTrackList,
  selectAudioTrack = vi.fn(),
  locale,
  group,
}: {
  audioTrackList?: MediaAudioTrack[];
  selectAudioTrack?: (value: string) => void;
  locale?: string;
  group?: React.ReactNode;
} = {}) {
  const { Wrapper } = createPlayerWrapper({ audioTrackList, selectAudioTrack });
  const content = (
    <Menu.Root defaultOpen>
      <AudioTrackRadioGroup.Root>
        <Menu.Popup>
          <Menu.Content>
            {group ?? <AudioTrackRadioGroup.Options renderItem={(props) => <Menu.RadioItem {...props} />} />}
          </Menu.Content>
        </Menu.Popup>
      </AudioTrackRadioGroup.Root>
    </Menu.Root>
  );

  render(locale ? <I18nProvider locale={locale}>{content}</I18nProvider> : content, { wrapper: Wrapper });

  return { selectAudioTrack };
}

describe('AudioTrackRadioGroup', () => {
  it('renders generated radio item props and option state', () => {
    const states: AudioTrackRadioGroup.ItemState[] = [];

    renderAudioTrackRadioGroup({
      group: (
        <AudioTrackRadioGroup.Options
          renderItem={(props, state) => {
            states.push(state);
            return <Menu.RadioItem {...props} />;
          }}
        />
      ),
    });

    const english = screen.getByRole('menuitemradio', { name: 'English' });
    const spanish = screen.getByRole('menuitemradio', { name: 'Spanish' });

    expect(english.getAttribute('data-track')).toBe('0');
    expect(english.getAttribute('aria-checked')).toBe('true');
    expect(spanish.getAttribute('data-track')).toBe('1');
    expect(spanish.getAttribute('aria-checked')).toBe('false');
    expect(states.slice(-2)).toEqual([
      expect.objectContaining({ value: '0', label: 'English', checked: true }),
      expect.objectContaining({ value: '1', label: 'Spanish', checked: false }),
    ]);
  });

  it('selects an audio track', () => {
    const selectAudioTrack = vi.fn();

    renderAudioTrackRadioGroup({ selectAudioTrack });

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Spanish' }));

    expect(selectAudioTrack).toHaveBeenCalledWith('1');
  });

  it('exposes group state through attributes and callbacks', () => {
    const ref = createRef<HTMLDivElement>();

    renderAudioTrackRadioGroup({
      group: (
        <AudioTrackRadioGroup.Options
          ref={ref}
          data-testid="group"
          className={(state) => `audio-${state.availability}`}
          renderItem={(props) => <Menu.RadioItem {...props} />}
        />
      ),
    });

    const group = screen.getByTestId('group');

    expect(ref.current).toBe(group);
    expect(group.classList.contains('audio-available')).toBe(true);
    expect(group.getAttribute('aria-label')).toBe('Audio');
    expect(group.getAttribute('data-audio-track')).toBe('0');
    expect(group.getAttribute('data-availability')).toBe('available');
    expect(group.hasAttribute('data-disabled')).toBe(false);
    expect(group.hidden).toBe(false);
  });

  it('hides and disables the group when track selection is unavailable', () => {
    renderAudioTrackRadioGroup({ audioTrackList: [defaultAudioTrackList[0]!] });

    const group = document.querySelector<HTMLElement>('[role="group"]');

    expect(group).toBeTruthy();
    expect(group?.hidden).toBe(true);
    expect(group?.getAttribute('aria-disabled')).toBe('true');
    expect(group?.hasAttribute('data-disabled')).toBe(true);
    expect(group?.hasAttribute('data-hidden')).toBe(true);
    expect(group?.getAttribute('data-availability')).toBe('unavailable');
  });

  it('supports custom group and item roots', () => {
    renderAudioTrackRadioGroup({
      group: (
        <AudioTrackRadioGroup.Options
          render={(props, state) => <section {...props} data-value={state.value} />}
          renderItem={(props, state) => (
            <Menu.RadioItem {...props}>
              <span>{state.label}</span>
              <Menu.ItemIndicator checked={state.checked}>✓</Menu.ItemIndicator>
            </Menu.RadioItem>
          )}
        />
      ),
    });

    const group = screen.getByRole('group', { name: 'Audio' });

    expect(group.tagName).toBe('SECTION');
    expect(group.getAttribute('data-value')).toBe('0');
    expect(screen.getByRole('menuitemradio', { name: 'English' }).querySelector('[aria-hidden="true"]')).toBeTruthy();
    expect(screen.getByRole('menuitemradio', { name: 'Spanish' })).toBeTruthy();
  });

  it('translates the default accessible label', () => {
    registerI18n('xx', { 'menu.audio': 'Audio translated' });
    renderAudioTrackRadioGroup({ locale: 'xx' });

    expect(screen.getByRole('group', { name: 'Audio translated' })).toBeTruthy();
  });

  it('lets explicit labeling override the default label', () => {
    renderAudioTrackRadioGroup({
      group: (
        <>
          <span id="audio-label">Choose audio</span>
          <AudioTrackRadioGroup.Options
            aria-labelledby="audio-label"
            renderItem={(props) => <Menu.RadioItem {...props} />}
          />
        </>
      ),
    });

    const group = screen.getByRole('group', { name: 'Choose audio' });

    expect(group.hasAttribute('aria-label')).toBe(false);
  });
});

describe('AudioTrackRadioGroup in a settings submenu', () => {
  /** Player wrapper backed by a store whose track list can change while rendered. */
  function createAudioTrackPlayer(initialTracks: MediaAudioTrack[]) {
    let update: (patch: Record<string, unknown>) => void = () => {};
    const selectAudioTrack = vi.fn();
    const store = createStore<unknown>()<MediaAudioTrackState>({
      name: 'audioTrack',
      state: ({ set }) => {
        update = set;
        return { audioTrackList: initialTracks, selectAudioTrack };
      },
    });
    // SAFETY: the radio group only reads the audio-track slice of the player store.
    const value = {
      store: store as unknown as PlayerContextValue['store'],
      media: null,
      container: null,
      setMedia: vi.fn(),
      setContainer: vi.fn(),
    };

    return {
      setTracks(tracks: MediaAudioTrack[]): void {
        act(() => {
          update({ audioTrackList: tracks });
          flush();
        });
      },
      Wrapper({ children }: { children: ReactNode }) {
        return (
          <PlayerContextProvider value={value}>
            <I18nProvider>{children}</I18nProvider>
          </PlayerContextProvider>
        );
      },
    };
  }

  /** A still-available sibling option source, like the captions entry in the real settings menu. */
  function CaptionsOptionPublisher() {
    useMenuOptionState({ value: 'Off', disabled: false, hidden: false, availability: 'available' });

    return null;
  }

  function SettingsFixture() {
    return (
      <Menu.Root defaultOpen>
        <Menu.Trigger>Settings</Menu.Trigger>
        <Menu.Popup>
          <Menu.Content data-testid="root-content">
            <Menu.Item data-testid="captions-item">Captions</Menu.Item>
            <CaptionsOptionPublisher />
            <Menu.Root defaultOpen>
              <Menu.Trigger data-testid="audio-trigger">Audio</Menu.Trigger>
              <Menu.Content data-testid="audio-content">
                <AudioTrackRadioGroup.Root>
                  <AudioTrackRadioGroup.Options renderItem={(props) => <Menu.RadioItem {...props} />} />
                </AudioTrackRadioGroup.Root>
              </Menu.Content>
            </Menu.Root>
          </Menu.Content>
        </Menu.Popup>
      </Menu.Root>
    );
  }

  async function flushFrames(count = 4): Promise<void> {
    await act(async () => {
      for (let frame = 0; frame < count; frame++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    });
  }

  it('keeps focus in the menu when the track list shrinks while the submenu is open', async () => {
    const player = createAudioTrackPlayer(defaultAudioTrackList);

    render(<SettingsFixture />, { wrapper: player.Wrapper });

    // Opening the submenu highlights and focuses the checked track.
    const english = await screen.findByRole('menuitemradio', { name: 'English' });

    await waitFor(() => {
      expect(english.hasAttribute('data-highlighted')).toBe(true);
      expect(document.activeElement).toBe(english);
    });

    // The audio list drops below two tracks while the submenu page is open.
    player.setTracks([defaultAudioTrackList[0]!]);

    await waitFor(() => {
      // The submenu page auto-closes. The Audio entry itself stays withdrawn only in the html package, where
      // submenu pages stay mounted; here the page unmounts on close, which clears the option state that hid the
      // trigger (the html test asserts the withdrawal).
      expect(screen.queryByTestId('audio-content')).toBeNull();
    });

    await flushFrames();

    // Focus must sit on a visible root item — never the page, the hidden trigger, or the document body — and the
    // settings menu must stay open.
    const captions = screen.getByTestId('captions-item');

    expect(screen.queryByTestId('root-content')).not.toBeNull();
    expect(captions.hasAttribute('data-highlighted')).toBe(true);
    expect(document.activeElement).toBe(captions);
  });

  it('restores highlight when the focused track is removed while the submenu stays open', async () => {
    const tracks: MediaAudioTrack[] = [
      { id: '0', kind: 'main', label: 'English', language: 'en', enabled: true },
      { id: '1', kind: 'alternative', label: 'Spanish', language: 'es', enabled: false },
      { id: '2', kind: 'alternative', label: 'French', language: 'fr', enabled: false },
    ];
    const player = createAudioTrackPlayer(tracks);

    render(<SettingsFixture />, { wrapper: player.Wrapper });

    const french = await screen.findByRole('menuitemradio', { name: 'French' });

    await waitFor(() => {
      expect(screen.getByRole('menuitemradio', { name: 'English' }).hasAttribute('data-highlighted')).toBe(true);
    });

    french.focus();

    await waitFor(() => expect(french.hasAttribute('data-highlighted')).toBe(true));

    // Removing the focused track unmounts its item while the menu stays open.
    player.setTracks([tracks[0]!, tracks[1]!]);

    await waitFor(() => expect(screen.queryByRole('menuitemradio', { name: 'French' })).toBeNull());

    const english = screen.getByRole('menuitemradio', { name: 'English' });
    const spanish = screen.getByRole('menuitemradio', { name: 'Spanish' });

    await flushFrames();

    // Focus recovers onto the checked item so keyboard navigation keeps working.
    expect(document.activeElement).toBe(english);
    expect(english.hasAttribute('data-highlighted')).toBe(true);

    fireEvent.keyDown(english, { key: 'ArrowDown' });

    expect(spanish.hasAttribute('data-highlighted')).toBe(true);
    expect(document.activeElement).toBe(spanish);
  });
});
