// Testovací kandidát: nekonečná smyčka. Harness ho musí po limitu ukončit (I8).
export function chooseAlternative() {
  for (;;) {
    // never returns
  }
}
