window.PV = window.PV || {};

/**
 * A styled dropdown.
 *
 * The native <select> stays in the DOM and keeps its value, so everything
 * that reads it still works. The dropdown is only a face for it: picking an
 * option sets the select's value and fires its change event, which is what
 * the rest of the editor listens to.
 *
 * The list is shown with the Popover API, which puts it in the top layer.
 * That matters here: the side panel slides in with a transform, and a
 * transformed ancestor becomes the containing block for fixed position
 * elements, so a list placed with position: fixed would end up inside the
 * panel and clipped by the sections. In the top layer it is free of all of
 * that, and clicking outside closes it for free.
 */
window.PV.Dropdown = {
  instances: [],
  supportsPopover: typeof HTMLElement !== 'undefined' &&
    HTMLElement.prototype.hasOwnProperty('popover'),

  /** Drop the dropdowns of the previous panel, so their listeners go too. */
  reset() {
    this.instances.forEach((instance) => instance.destroy());
    this.instances = [];
  },

  enhanceAll(root) {
    this.reset();
    if (!root) return;
    root.querySelectorAll('select').forEach((select) => {
      const instance = this.enhance(select);
      if (instance) this.instances.push(instance);
    });
  },

  enhance(select) {
    if (!select || select.dataset.pvSelect === 'done') return null;
    select.dataset.pvSelect = 'done';

    const options = Array.prototype.map.call(select.options, (o) => ({
      value: o.value,
      label: o.textContent.trim()
    }));
    if (!options.length) return null;

    const abort = new AbortController();
    const signal = abort.signal;
    const popover = this.supportsPopover;

    const wrap = document.createElement('div');
    wrap.className = 'pv-select';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'pv-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const label = document.createElement('span');
    label.className = 'pv-select-label';

    const chevron = document.createElement('span');
    chevron.className = 'pv-select-chevron';
    chevron.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>';

    trigger.appendChild(label);
    trigger.appendChild(chevron);

    const list = document.createElement('div');
    list.className = 'pv-select-list';
    list.setAttribute('role', 'listbox');
    list.dataset.open = 'false';
    if (popover) {
      list.setAttribute('popover', 'auto');
    } else {
      list.hidden = true;
    }

    const items = options.map((opt) => {
      const item = document.createElement('div');
      item.className = 'pv-select-option';
      item.setAttribute('role', 'option');
      // A div is not focusable by default, but the options have to be
      // reachable with the keyboard.
      item.tabIndex = -1;
      item.dataset.value = opt.value;
      item.textContent = opt.label;
      const check = document.createElement('span');
      check.className = 'pv-select-check';
      check.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
      item.appendChild(check);
      list.appendChild(item);
      return item;
    });

    wrap.appendChild(trigger);
    wrap.appendChild(list);
    select.parentNode.insertBefore(wrap, select);
    select.classList.add('pv-select-hidden');

    let activeIndex = 0;
    let isOpen = false;

    const paint = () => {
      const current = select.value;
      const match = options.find((o) => o.value === current);
      label.textContent = (match || options[0]).label;
      items.forEach((item, i) => {
        item.setAttribute('aria-selected', String(item.dataset.value === current));
        item.classList.toggle('active', i === activeIndex);
      });
    };

    /** Put the list under (or over) the trigger, in viewport coordinates. */
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      const height = list.offsetHeight;
      const needed = height + 12;
      const below = window.innerHeight - rect.bottom;
      const up = below < needed && rect.top > needed;

      list.classList.toggle('up', up);
      list.style.left = rect.left + 'px';
      list.style.width = rect.width + 'px';
      list.style.top = (up ? rect.top - height - 6 : rect.bottom + 6) + 'px';
    };

    const setOpen = (on) => {
      if (on === isOpen) return;
      isOpen = on;
      list.dataset.open = on ? 'true' : 'false';
      trigger.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (popover) {
        if (on) list.showPopover();
        else list.hidePopover();
      } else {
        list.hidden = !on;
      }
    };

    const open = () => {
      // Opening starts on the option that is selected.
      const index = options.findIndex((o) => o.value === select.value);
      if (index !== -1) activeIndex = index;
      paint();
      setOpen(true);
      place();
    };

    const close = () => {
      setOpen(false);
    };

    const choose = (item) => {
      const value = item.dataset.value;
      if (select.value !== value) {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      paint();
      close();
      trigger.focus();
    };

    const move = (index) => {
      activeIndex = (index + items.length) % items.length;
      paint();
      items[activeIndex].focus();
    };

    // The option that has the focus is where the arrow keys continue from.
    const focusedIndex = () => {
      const root = trigger.getRootNode();
      const active = root && root.activeElement ? root.activeElement : null;
      const index = items.indexOf(active);
      return index === -1 ? activeIndex : index;
    };

    trigger.addEventListener('click', () => {
      if (isOpen) close();
      else open();
    }, { signal });

    items.forEach((item, i) => {
      item.addEventListener('click', () => choose(item), { signal });
      item.addEventListener('mousemove', () => {
        activeIndex = i;
        paint();
      }, { signal });
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
        const item = items[activeIndex];
        if (item) item.focus();
      }
    }, { signal });

    list.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        move(focusedIndex() + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        move(focusedIndex() - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        move(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        move(items.length - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
        trigger.focus();
      } else if (e.key === 'Tab') {
        close();
      }
    }, { signal });

    // The popover closes itself when clicking outside or pressing Escape.
    list.addEventListener('close', () => {
      isOpen = false;
      list.dataset.open = 'false';
      trigger.setAttribute('aria-expanded', 'false');
    }, { signal });

    if (!popover) {
      // Without the popover API the list has to be dismissed by hand. The
      // event comes from inside the shadow tree, so the path is checked
      // rather than the target.
      document.addEventListener('pointerdown', (e) => {
        if (!isOpen) return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (path.indexOf(wrap) !== -1) return;
        close();
      }, { signal });
    }

    // Follow the trigger while the panel scrolls or the window resizes.
    const reposition = () => {
      if (isOpen) place();
    };
    window.addEventListener('scroll', reposition, { signal, capture: true });
    window.addEventListener('resize', reposition, { signal });

    paint();

    return {
      wrap: wrap,
      trigger: trigger,
      list: list,
      destroy: () => abort.abort()
    };
  }
};
