const inputSelectors = [
  'textarea[placeholder*="消息"]',
  'textarea[placeholder*="沟通"]',
  'input[placeholder*="消息"]',
  'input[placeholder*="沟通"]',
  '.chat-input textarea',
  '.chat-input input',
  '[contenteditable="true"][role="textbox"]',
  '.chat-input [contenteditable="true"]',
  '[class*="chat"] [contenteditable="true"]',
  'textarea',
]

function setNativeValue(element: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  setter?.call(element, value)
}

export function fillBossChatInput(text: string): boolean {
  for (const selector of inputSelectors) {
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector))
    const input = candidates.find((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    })

    if (!input) continue

    input.focus()

    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
      setNativeValue(input, text)
    } else if (input.isContentEditable) {
      input.textContent = text
    } else {
      continue
    }

    // React/Vue controlled inputs generally listen to bubbling input events.
    input.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      inputType: 'insertText',
      data: text,
    }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.dispatchEvent(new Event('blur', { bubbles: true }))
    input.focus()
    return true
  }

  return false
}
