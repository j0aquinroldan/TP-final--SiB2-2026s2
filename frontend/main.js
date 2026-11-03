import { connect, state, setStatus } from "./wallet.js";
import * as energy from "./modules/energy.js";

// Para sumar un módulo (banco de tiempo, DAO…): importarlo y agregarlo acá.
const MODULES = { energia: { title: "Energía", render: energy.render } };

const nav = document.getElementById("nav");
const view = document.getElementById("view");
nav.innerHTML = Object.entries(MODULES).map(([k, m]) => `<a href="#/${k}">${m.title}</a>`).join("");

async function route() {
  if (!state.account) return;
  const mod = MODULES[location.hash.slice(2)] || MODULES.energia;
  try { await mod.render(view); } catch (e) { setStatus("✖ " + (e.shortMessage || e.message)); }
}

document.getElementById("connect").onclick = async () => {
  try {
    await connect();
    document.getElementById("connect").textContent = state.account.slice(0, 6) + "…" + state.account.slice(-4);
    await route();
  } catch (e) { setStatus("✖ " + (e.shortMessage || e.message)); }
};
window.addEventListener("hashchange", route);
