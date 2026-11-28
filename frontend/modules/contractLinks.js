import { ADDRESSES, CONFIG, SECTION_CONTRACTS, getAddressExplorerUrl } from "../contracts.js";

function shortAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

// Obtiene los contratos configurados para una sección leyendo dinámicamente desde ADDRESSES y SECTION_CONTRACTS
export function resolveSectionContracts(sectionKey, overrideKeys = null) {
  const keys = Array.isArray(overrideKeys)
    ? overrideKeys
    : (SECTION_CONTRACTS[sectionKey] || []);

  return keys
    .map((key) => {
      const address = ADDRESSES[key];
      if (!address) return null;
      return {
        key,
        name: key,
        address,
        url: getAddressExplorerUrl(address, CONFIG.chainId),
      };
    })
    .filter(Boolean);
}

/**
 * Renderiza o actualiza el pie de contratos involucrados al final de un contenedor/sección.
 * Si se pasa un objeto `dynamicAddresses` (direcciones leídas on-chain como el verifier),
 * las incluye dinámicamente junto con las de ADDRESSES.
 */
export function renderSectionContractsFooter(container, sectionKey, options = {}) {
  if (!container) return;

  const { contractKeys = null, extraContracts = [] } = options;
  const baseContracts = resolveSectionContracts(sectionKey, contractKeys);

  const merged = [...baseContracts];
  for (const extra of extraContracts) {
    if (!extra || !extra.address) continue;
    const exists = merged.some(
      (item) => item.address.toLowerCase() === extra.address.toLowerCase()
    );
    if (!exists) {
      merged.push({
        key: extra.key || extra.name || "Contract",
        name: extra.name || extra.key || "Contract",
        address: extra.address,
        url: extra.url || getAddressExplorerUrl(extra.address, CONFIG.chainId),
      });
    }
  }

  let footer = container.querySelector(":scope > .section-contracts-footer");
  if (!footer) {
    footer = document.createElement("footer");
    footer.className = "section-contracts-footer";
    container.appendChild(footer);
  } else if (container.lastElementChild !== footer) {
    // Asegura que quede siempre al pie de la sección
    container.appendChild(footer);
  }

  if (merged.length === 0) {
    footer.innerHTML = `<span class="section-contracts-label">Contratos involucrados:</span> <span class="section-contracts-empty">Sin contratos configurados</span>`;
    return;
  }

  const itemsHtml = merged
    .map((c) => {
      const linkAttrs = c.url
        ? `href="${c.url}" target="_blank" rel="noopener noreferrer" title="Ver ${c.name} (${c.address}) en el explorador"`
        : `title="${c.name}: ${c.address}"`;
      const tagOpen = c.url ? `<a ${linkAttrs} class="contract-chip">` : `<span ${linkAttrs} class="contract-chip contract-chip--static">`;
      const tagClose = c.url ? `</a>` : `</span>`;
      return `${tagOpen}<span class="contract-chip-name">${c.name}</span> <code class="contract-chip-addr">${shortAddress(c.address)}</code>${tagClose}`;
    })
    .join("");

  footer.innerHTML = `
    <span class="section-contracts-label">Contratos involucrados:</span>
    <div class="section-contracts-list">${itemsHtml}</div>
  `;
}

/**
 * Aplica los pies de contratos a todas las secciones principales del DOM.
 */
export function renderAllSectionFooters() {
  const sectionMap = [
    { el: document.getElementById("panel-energy"), key: "energy" },
    { el: document.getElementById("panel-governance"), key: "governance" },
    { el: document.getElementById("panel-certificates"), key: "certificates" },
    { el: document.getElementById("panel-credits"), key: "credits" },
    { el: document.getElementById("panel-services"), key: "services" },
    { el: document.getElementById("panel-reservations"), key: "reservations" },
    { el: document.getElementById("panel-inspector"), key: "inspector" },
    { el: document.querySelector("#onboarding-section section"), key: "onboarding" },
  ];

  for (const { el, key } of sectionMap) {
    if (el) {
      renderSectionContractsFooter(el, key);
    }
  }
}
