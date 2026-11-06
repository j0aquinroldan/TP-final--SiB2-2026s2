import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.min.js";
import { getSigner, getProvider, getUserAddress } from "../wallet.js";
import { ABI, ADDRESSES } from "../contracts.js";

const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

export async function render(root) {
  const { EnergyToken: token, EnergyMarket: market } = state.contracts;
  const me = state.account;

  // El verificador se lee del token: sigue funcionando después de setVerifier()
  const verifier = new ethers.Contract(await token.verifier(), ABI.Verifier, state.signer);
  const [bal, certified, count] = await Promise.all([
    token.balanceOf(me), verifier.isCertified(me), market.nextListingId(),
  ]);
  const all = await Promise.all([...Array(Number(count)).keys()].map((i) => market.listings(i)));
  const listings = all
    .map((l, id) => ({ id, seller: l.seller, amount: l.amount, price: l.pricePerKwh }))
    .filter((l) => l.amount > 0n);

  const rows = listings.map((l) => `<tr>
    <td>#${l.id}</td><td>${short(l.seller)}</td><td>${l.amount}</td><td>${formatEther(l.price)} ETH</td>
    <td>${l.seller.toLowerCase() === me.toLowerCase()
      ? `<button data-cancel="${l.id}">Cancelar</button>`
      : `<input type="number" min="1" max="${l.amount}" value="${l.amount}" id="q${l.id}"><button data-buy="${l.id}">Comprar</button>`}</td>
  </tr>`).join("");

  // Evaluamos si el usuario es productor certificado para mostrar las secciones de producción/venta
  const isProducerCertified = certified; // TEST se puede poner como false para simular que sos solo consumidor

  root.innerHTML = `
    <section>
      <h2>Mi cuenta</h2>
      <p><b>${bal}</b> kWh · ${certified ? "Productor certificado ✔" : "Consumidor (No certificado para producir)"}</p>
    </section>

    ${isProducerCertified ? `
    <section>
      <h2>Producir</h2>
      <input id="mintAmt" type="number" min="1" placeholder="kWh"><button id="mint">Acuñar</button>
    </section>
    <section>
      <h2>Vender</h2>
      <input id="sellAmt" type="number" min="1" placeholder="kWh">
      <input id="sellPrice" type="text" placeholder="ETH por kWh"><button id="sell">Publicar oferta</button>
    </section>
    ` : ''}

    <section>
      <h2>Consumir (quemar kWh)</h2>
      <input id="burnAmt" type="number" min="1" placeholder="kWh"><button id="burn">Quemar</button>
    </section>

    <section>
      <h2>Ofertas activas</h2>
      ${rows ? `<table><tr><th>ID</th><th>Vendedor</th><th>kWh</th><th>Precio/kWh</th><th></th></tr>${rows}</table>` : "<p>No hay ofertas.</p>"}
    </section>`;

  const done = () => render(root);
  const num = (sel) => BigInt(root.querySelector(sel).value || 0);

  // Los listeners de producción y venta solo se asignan si el elemento existe en el DOM
  const mintBtn = root.querySelector("#mint");
  if (mintBtn) {
    mintBtn.onclick = () => sendTx(() => token.mint(num("#mintAmt")), done);
  }

  const burnBtn = root.querySelector("#burn");
  if (burnBtn) {
    burnBtn.onclick = () => sendTx(() => token.burn(num("#burnAmt")), done);
  }

  const sellBtn = root.querySelector("#sell");
  if (sellBtn) {
    sellBtn.onclick = () => sendTx(async () => {
      const amount = num("#sellAmt");
      const price = parseEther(root.querySelector("#sellPrice").value || "0");
      if ((await token.allowance(me, ADDRESSES.EnergyMarket)) < amount)
        await (await token.approve(ADDRESSES.EnergyMarket, amount)).wait();
      return market.createListing(amount, price);
    }, done);
  }

  root.querySelectorAll("[data-buy]").forEach((b) => (b.onclick = () => sendTx(() => {
    const l = listings.find((x) => x.id === Number(b.dataset.buy));
    const qty = num("#q" + l.id);
    return market.buy(l.id, qty, { value: qty * l.price });
  }, done)));
  root.querySelectorAll("[data-cancel]").forEach((b) =>
    (b.onclick = () => sendTx(() => market.cancelListing(b.dataset.cancel), done)));
}