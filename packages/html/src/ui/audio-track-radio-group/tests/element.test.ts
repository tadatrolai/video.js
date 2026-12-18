import type { AnyPlayerStore } from '@videojs/core/dom';
import { registerI18n, resetI18nRegistry } from '@videojs/core/i18n';
import type { PropertyValues } from '@videojs/element';
import { ContextConsumer, ContextProvider } from '@videojs/element/context';
import type { MediaAudioTrackState } from '@videojs/media';
import { createStore, flush } from '@videojs/store';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { MediaI18nProviderElement } from '../../../i18n/provider-element';
import { playerContext } from '../../../player/context';
import { MenuContentElement } from '../../menu/content';
import { menuContext } from '../../menu/context';
import { MenuElement } from '../../menu/element';
import { MenuItemElement } from '../../menu/item';
import { MenuItemIndicatorElement } from '../../menu/item-indicator';
import { MenuRadioGroupElement } from '../../menu/radio-group';
import { MenuRadioItemElement } from '../../menu/radio-item';
import { UIElement } from '../../ui-element';
import { AudioTrackRadioGroupElement } from '../element';

let tagCounter = 0;

function uniqueTag(base: string): string {
  return `${base}-${tagCounter++}`;
}

function createElement<Element extends HTMLElement>(Base: abstract new () => Element): Element {
  const tag = uniqueTag('test-el');

  customElements.define(tag, class extends (Base as unknown as typeof HTMLElement) {});
  return document.createElement(tag) as Element;
}

function defineElement(tagName: string, Base: CustomElementConstructor): void {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, Base);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForAssertion(assertion: () => void): Promise<void> {
  let error: unknown;

  for (let index = 0; index < 10; index++) {
    try {
      assertion();
      return;
    } catch (caught) {
      error = caught;
      await nextFrame();
    }
  }

  throw error;
}

function createAudioTrackStore({
  audioTrackList = [
    { id: '0', kind: 'main', label: 'English', language: 'en', enabled: true },
    { id: '1', kind: 'alternative', label: 'Spanish', language: 'es', enabled: false },
  ],
  selectAudioTrack = vi.fn(),
}: {
  audioTrackList?: MediaAudioTrackState['audioTrackList'] | undefined;
  selectAudioTrack?: MediaAudioTrackState['selectAudioTrack'] | undefined;
} = {}): AnyPlayerStore {
  return createStore<unknown>()<MediaAudioTrackState>({
    name: 'audioTrack',
    state: () => ({
      audioTrackList,
      selectAudioTrack,
    }),
  }) as unknown as AnyPlayerStore;
}

class TestPlayerProviderElement extends UIElement {
  store: AnyPlayerStore = createAudioTrackStore();

  readonly #provider = new ContextProvider(this, { context: playerContext });

  override connectedCallback(): void {
    this.#provider.setValue(this.store);
    super.connectedCallback();
  }

  setStore(store: AnyPlayerStore): void {
    this.store = store;
    this.#provider.setValue(store);
  }
}

/** Publishes a visible option state so the root page keeps a second option source, like real settings menus. */
class TestOptionPublisherElement extends UIElement {
  readonly #optionSource = Symbol('captions-option');
  readonly #menu = new ContextConsumer(this, {
    context: menuContext,
    subscribe: true,
    callback: () => this.#publish(),
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.#publish();
  }

  override disconnectedCallback(): void {
    this.#menu.value?.setOptionState(this.#optionSource, null);
    super.disconnectedCallback();
  }

  protected override update(changed: PropertyValues): void {
    super.update(changed);

    this.#publish();
  }

  #publish(): void {
    this.#menu.value?.setOptionState(this.#optionSource, {
      value: 'Off',
      disabled: false,
      hidden: false,
      availability: 'available',
    });
  }
}

defineElement(MenuElement.tagName, MenuElement);
defineElement(MenuContentElement.tagName, MenuContentElement);
defineElement(MenuItemElement.tagName, MenuItemElement);
defineElement(MenuRadioGroupElement.tagName, MenuRadioGroupElement);
defineElement(MenuRadioItemElement.tagName, MenuRadioItemElement);
defineElement(MenuItemIndicatorElement.tagName, MenuItemIndicatorElement);
defineElement(AudioTrackRadioGroupElement.tagName, AudioTrackRadioGroupElement);
defineElement(MediaI18nProviderElement.tagName, MediaI18nProviderElement);
defineElement('test-audio-track-player', TestPlayerProviderElement);

function setup({
  audioTrackList,
  selectAudioTrack,
  locale,
}: {
  audioTrackList?: MediaAudioTrackState['audioTrackList'] | undefined;
  selectAudioTrack?: MediaAudioTrackState['selectAudioTrack'] | undefined;
  locale?: string | undefined;
} = {}) {
  const store = createAudioTrackStore({ audioTrackList, selectAudioTrack });
  const provider = document.createElement('test-audio-track-player') as TestPlayerProviderElement;
  const menu = createElement(MenuElement);
  const options = createElement(AudioTrackRadioGroupElement);

  provider.setStore(store);

  menu.append(options);
  provider.append(menu);

  if (locale) {
    const i18n = new MediaI18nProviderElement();

    i18n.setAttribute('lang', locale);
    i18n.append(provider);
    document.body.append(i18n);
  } else {
    document.body.append(provider);
  }

  return { menu, options };
}

async function waitForMenu(menu: MenuElement, options?: AudioTrackRadioGroupElement): Promise<void> {
  await menu.updateComplete;
  await options?.updateComplete;

  const group = menu.querySelector<AudioTrackRadioGroupElement>(AudioTrackRadioGroupElement.tagName);

  await group?.updateComplete;

  const items = [...menu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)];
  const indicators = [...menu.querySelectorAll<MenuItemIndicatorElement>(MenuItemIndicatorElement.tagName)];

  await Promise.all(items.map((item) => item.updateComplete));
  await Promise.all(indicators.map((indicator) => indicator.updateComplete));
}

afterEach(() => {
  resetI18nRegistry();
  document.body.innerHTML = '';
});

describe('AudioTrackRadioGroupElement', () => {
  it('renders audio track radio items', async () => {
    const { menu, options } = setup();

    await waitForMenu(menu, options);

    const items = [...menu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)];

    expect(items.map((item) => item.textContent)).toEqual(['English', 'Spanish']);
    await waitForAssertion(() => {
      expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    });
  });

  it('renders translated default labels', async () => {
    const { menu, options } = setup({
      locale: 'x-test-audio',
      audioTrackList: [
        { id: '0', label: '', language: '', enabled: true },
        { id: '1', label: 'English', language: 'en', enabled: false },
      ],
    });

    await waitForMenu(menu, options);

    registerI18n('x-test-audio', { 'menu.audio': 'Sound' });

    await waitForAssertion(() => {
      const items = [...menu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)];

      expect(items.map((item) => item.textContent)).toEqual(['Sound', 'English']);
    });
  });

  it('keeps authored track labels literal', async () => {
    registerI18n('x-test-audio', { Default: 'Standard', 'menu.audio': 'Sound' });
    const { menu, options } = setup({
      locale: 'x-test-audio',
      audioTrackList: [
        { id: '0', label: 'Default', language: '', enabled: true },
        { id: '1', label: 'English', language: 'en', enabled: false },
      ],
    });

    await waitForMenu(menu, options);

    await waitForAssertion(() => {
      expect(options.getAttribute('aria-label')).toBe('Sound');
      const items = [...menu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)];

      expect(items.map((item) => item.textContent)).toEqual(['Default', 'English']);
    });
  });

  it('sets the selected audio track', async () => {
    const selectAudioTrack = vi.fn();
    const { menu, options } = setup({ selectAudioTrack });

    await waitForMenu(menu, options);

    const item = [...menu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)].find(
      (candidate) => candidate.value === '1'
    )!;

    item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(selectAudioTrack).toHaveBeenCalledWith('1');
  });

  it('keeps focus in the menu when the track list shrinks while the submenu is open', async () => {
    let update: (patch: Record<string, unknown>) => void = () => {};
    const store = createStore<unknown>()<MediaAudioTrackState>({
      name: 'audioTrack',
      state: ({ set }) => {
        update = set;
        return {
          audioTrackList: [
            { id: '0', kind: 'main', label: 'English', language: 'en', enabled: true },
            { id: '1', kind: 'alternative', label: 'Spanish', language: 'es', enabled: false },
          ],
          selectAudioTrack: vi.fn(),
        };
      },
    }) as unknown as AnyPlayerStore;

    const provider = document.createElement('test-audio-track-player') as TestPlayerProviderElement;
    const menu = createElement(MenuElement) as MenuElement;
    const content = document.createElement(MenuContentElement.tagName) as MenuContentElement;
    const captions = document.createElement(MenuItemElement.tagName) as MenuItemElement;
    const trigger = document.createElement(MenuItemElement.tagName) as MenuItemElement;
    const submenu = document.createElement(MenuContentElement.tagName) as MenuContentElement;
    const group = document.createElement(AudioTrackRadioGroupElement.tagName) as AudioTrackRadioGroupElement;
    const captionsPublisher = createElement(TestOptionPublisherElement);

    menu.id = 'settings-menu-shrink';
    content.id = 'root-content-shrink';
    submenu.id = 'audio-content-shrink';
    trigger.commandfor = 'audio-content-shrink';
    captions.textContent = 'Captions';
    trigger.textContent = 'Audio';

    submenu.append(group);
    content.append(captions, captionsPublisher, trigger, submenu);
    menu.append(content);
    provider.setStore(store);
    provider.append(menu);
    document.body.append(provider);

    await Promise.all([menu.updateComplete, content.updateComplete, submenu.updateComplete, group.updateComplete]);

    menu.open = true;
    await menu.updateComplete;

    trigger.click();
    await waitForAssertion(() => expect(submenu.open).toBe(true));

    const english = [...submenu.querySelectorAll<MenuRadioItemElement>(MenuRadioItemElement.tagName)].find(
      (candidate) => candidate.value === '0'
    )!;

    // Opening the submenu highlights and focuses the checked track.
    await waitForAssertion(() => {
      expect(english.hasAttribute('data-highlighted')).toBe(true);
      expect(document.activeElement).toBe(english);
    });

    // The audio list drops below two tracks while the submenu page is open.
    update({ audioTrackList: [{ id: '0', kind: 'main', label: 'English', language: 'en', enabled: true }] });
    flush();

    await waitForAssertion(() => {
      expect(submenu.open).toBe(false);
      expect(submenu.hidden).toBe(true);
      // The Audio entry is withdrawn from the settings menu.
      expect(trigger.hidden).toBe(true);
    });

    // Let the close transition and the deferred blur check settle.
    await nextFrame();
    await nextFrame();
    await nextFrame();

    // Focus must sit on a visible root item — never the hidden trigger or the document body — and the settings menu
    // must stay open.
    expect(menu.open).toBe(true);
    expect(captions.hasAttribute('data-highlighted')).toBe(true);
    expect(document.activeElement).toBe(captions);
  });
});
