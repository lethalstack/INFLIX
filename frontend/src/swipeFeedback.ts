// Unsupported devices simply keep the visual transition.
export function swipeFeedback() {
  navigator.vibrate?.(10);
}
