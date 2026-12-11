import { getFlavourLabel, normalizeFlavourKey } from './catalog.mjs';

export const MIN_CANNOLI_ORDER_PIECES = 6;

export function formatAud(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

/**
 * Finds exact 0-remainder pack combination if one exists (helpful for [6, 4] cups so 8 -> 2x4).
 * Returns Map<packSize, count> or null if no exact pack combination exists.
 */
function findExactPackCombination(totalPieces, sortedPacksAsc) {
  // DP up to reasonable piece counts
  if (totalPieces <= 0 || totalPieces > 500) return null;
  // dp[n] = { costCents, counts }
  const dp = Array(totalPieces + 1).fill(null);
  dp[0] = { costCents: 0, counts: new Map() };

  for (let i = 1; i <= totalPieces; i++) {
    for (const pv of sortedPacksAsc) {
      if (i >= pv.packSize && dp[i - pv.packSize]) {
        const prev = dp[i - pv.packSize];
        const candidateCost = prev.costCents + pv.priceCents;
        if (!dp[i] || candidateCost < dp[i].costCents) {
          const nextCounts = new Map(prev.counts);
          nextCounts.set(pv.packSize, (nextCounts.get(pv.packSize) || 0) + 1);
          dp[i] = { costCents: candidateCost, counts: nextCounts };
        }
      }
    }
  }
  return dp[totalPieces];
}

/**
 * Decomposes a piece count into available pack variants + pro-rated singles from smallest pack.
 * - Greedy largest-pack-first is primary for Cannolis ([35, 15, 6] -> 10 = 1x6 + 4 singles).
 * - If greedy leaves singles AND an exact 0-single combo exists that is <= greedy cost (or for ShriMisu [6,4] where 8 = 2x4),
 *   uses the exact pack combo when preferExactZeroRemainder is true.
 */
function decomposePieces(totalPieces, packVariants, { preferExactZeroRemainder = false } = {}) {
  const sortedDesc = [...packVariants].sort((a, b) => b.packSize - a.packSize);
  const sortedAsc = [...packVariants].sort((a, b) => a.packSize - b.packSize);
  const smallestPack = sortedAsc[0];
  const singleUnitCents = Math.round(smallestPack.priceCents / smallestPack.packSize);

  // Greedy pass
  let rem = totalPieces;
  const greedyLines = [];
  let greedyTotalCents = 0;

  for (const pv of sortedDesc) {
    if (rem >= pv.packSize) {
      const count = Math.floor(rem / pv.packSize);
      rem -= count * pv.packSize;
      const lineCents = count * pv.priceCents;
      greedyTotalCents += lineCents;
      greedyLines.push({
        type: 'pack',
        variant: pv,
        qty: count,
        piecesEach: pv.packSize,
        unitPriceCents: pv.priceCents,
        lineTotalCents: lineCents,
      });
    }
  }

  if (rem > 0) {
    const lineCents = rem * singleUnitCents;
    greedyTotalCents += lineCents;
    greedyLines.push({
      type: 'prorated_single',
      baseVariant: smallestPack,
      qty: rem,
      piecesEach: 1,
      unitPriceCents: singleUnitCents,
      lineTotalCents: lineCents,
    });
  }

  if (rem > 0 && preferExactZeroRemainder) {
    const exact = findExactPackCombination(totalPieces, sortedAsc);
    if (exact) {
      const exactLines = [];
      for (const pv of sortedDesc) {
        const count = exact.counts.get(pv.packSize) || 0;
        if (count > 0) {
          exactLines.push({
            type: 'pack',
            variant: pv,
            qty: count,
            piecesEach: pv.packSize,
            unitPriceCents: pv.priceCents,
            lineTotalCents: count * pv.priceCents,
          });
        }
      }
      return exactLines;
    }
  }

  return greedyLines;
}

/**
 * Decomposes arbitrary grams (like 750g) into available tub variants (1Kg, 500gm, 250gm).
 */
function decomposeGrams(totalGrams, tubVariants) {
  const sortedDesc = [...tubVariants].sort((a, b) => b.weightGrams - a.weightGrams);
  const smallest = sortedDesc[sortedDesc.length - 1];
  let rem = totalGrams;
  const lines = [];

  for (const tv of sortedDesc) {
    if (rem >= tv.weightGrams) {
      const count = Math.floor(rem / tv.weightGrams);
      rem -= count * tv.weightGrams;
      lines.push({ variant: tv, qty: count });
    }
  }
  if (rem > 0 && smallest) {
    // Round up remaining grams to smallest tub with note
    lines.push({ variant: smallest, qty: 1, roundedUpFromGrams: rem });
  }
  return lines;
}

function resolveFlavourVariants(product, requestedFlavourKey) {
  const fKey = normalizeFlavourKey(requestedFlavourKey);
  if (!fKey) return { matchedFlavourKey: null, variants: [] };

  const direct = product.variants.filter((v) => v.flavourKey === fKey);
  if (direct.length > 0) {
    return { matchedFlavourKey: fKey, variants: direct };
  }
  return { matchedFlavourKey: fKey, variants: [] };
}

/**
 * Calculates a 100% deterministic quote from structured order requests + normalized catalog.
 */
export function calculateOrderQuote(requestedItems, catalog) {
  const lineItems = [];
  const warnings = [];
  const unmatched = [];

  let totalCannoliPieces = 0;

  for (let idx = 0; idx < (requestedItems || []).length; idx++) {
    const req = requestedItems[idx];
    const product = catalog.products[req.productKey];

    if (!product) {
      unmatched.push({
        index: idx,
        raw: req.rawSegment || JSON.stringify(req),
        reason: `Unknown product "${req.productKey}"`,
      });
      continue;
    }

    const qty = Number(req.quantity) > 0 ? Number(req.quantity) : 1;

    // 1. Shrikhand Platter (no flavours/sizes)
    if (product.productKey === 'platter') {
      const v = product.variants[0];
      const count = Math.max(1, Math.round(qty));
      lineItems.push({
        id: `line_${lineItems.length + 1}`,
        productKey: 'platter',
        productTitle: product.title,
        flavourKey: null,
        flavourLabel: null,
        variantLabel: 'Standard Platter (3 x 100g + crisps)',
        sku: v.sku,
        qty: count,
        unitPriceCents: v.priceCents,
        lineTotalCents: count * v.priceCents,
        isProrated: false,
      });
      continue;
    }

    // Resolve flavour for products with flavours
    let flavourKey = normalizeFlavourKey(req.flavourKey);
    if (!flavourKey) {
      flavourKey = product.productKey === 'nut_bars' ? 'honey' : 'og';
      warnings.push(
        `${product.title}: Flavour was not specified${req.rawSegment ? ` in "${req.rawSegment}"` : ''} — defaulted to ${getFlavourLabel(flavourKey)}.`
      );
    }

    const { variants: flavourVariants } = resolveFlavourVariants(product, flavourKey);
    if (flavourVariants.length === 0) {
      const available = product.flavours.map((f) => f.label).join(', ');
      unmatched.push({
        index: idx,
        raw: req.rawSegment || `${product.title} (${flavourKey})`,
        reason: `"${getFlavourLabel(flavourKey)}" is not listed under ${product.title}. Available flavours: ${available}.`,
      });
      continue;
    }

    const displayFlavour = flavourVariants[0].flavourLabel || getFlavourLabel(flavourKey);

    // 2. Traditional Fried Cannolis
    if (product.productKey === 'cannoli') {
      if (req.unitMode === 'box' && req.packSize) {
        const targetBox = flavourVariants.find((v) => v.packSize === Number(req.packSize));
        if (targetBox) {
          const boxCount = Math.max(1, Math.round(qty));
          totalCannoliPieces += boxCount * targetBox.packSize;
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'cannoli',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: targetBox.sizeLabel,
            sku: targetBox.sku,
            qty: boxCount,
            piecesTotal: boxCount * targetBox.packSize,
            unitPriceCents: targetBox.priceCents,
            lineTotalCents: boxCount * targetBox.priceCents,
            isProrated: false,
          });
          continue;
        }
        // If requested box size doesn't exist (e.g. "box of 10 mango cannolis"), convert to total pieces!
        warnings.push(
          `${displayFlavour} Cannolis don't come in a Box of ${req.packSize} — priced as ${Math.round(qty) * Number(req.packSize)} pieces using Box breakdown + pro-rated singles.`
        );
      }

      const pieces =
        req.unitMode === 'box' && req.packSize
          ? Math.max(1, Math.round(qty * Number(req.packSize)))
          : Math.max(1, Math.round(qty));

      totalCannoliPieces += pieces;
      const breakdown = decomposePieces(pieces, flavourVariants, {
        preferExactZeroRemainder: false,
      });

      for (const part of breakdown) {
        if (part.type === 'pack') {
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'cannoli',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: part.variant.sizeLabel,
            sku: part.variant.sku,
            qty: part.qty,
            piecesTotal: part.qty * part.piecesEach,
            unitPriceCents: part.unitPriceCents,
            lineTotalCents: part.lineTotalCents,
            isProrated: false,
          });
        } else {
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'cannoli',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: `Single (pro-rated from ${part.baseVariant.sizeLabel} @ ${formatAud(part.baseVariant.priceCents)}/${part.baseVariant.packSize})`,
            sku: `${part.baseVariant.sku}-SINGLE`,
            qty: part.qty,
            piecesTotal: part.qty,
            unitPriceCents: part.unitPriceCents,
            lineTotalCents: part.lineTotalCents,
            isProrated: true,
          });
        }
      }
      continue;
    }

    // 3. Shrikhand Tubs (250gm, 500gm, 1Kg)
    if (product.productKey === 'shrikhand_tub') {
      let targetGrams = req.weightGrams ? Number(req.weightGrams) : null;
      if (!targetGrams) {
        targetGrams = 250;
        warnings.push(
          `Shrikhand Tub (${displayFlavour}): Size was not specified — defaulted to 250gm (500gm and 1Kg also available).`
        );
      }

      const exactTub = flavourVariants.find((v) => v.weightGrams === targetGrams);
      if (exactTub) {
        const count = Math.max(1, Math.round(qty));
        lineItems.push({
          id: `line_${lineItems.length + 1}`,
          productKey: 'shrikhand_tub',
          productTitle: product.title,
          flavourKey,
          flavourLabel: displayFlavour,
          variantLabel: exactTub.sizeLabel,
          sku: exactTub.sku,
          qty: count,
          unitPriceCents: exactTub.priceCents,
          lineTotalCents: count * exactTub.priceCents,
          isProrated: false,
        });
      } else {
        // E.g. "750g mango shrikhand" -> 1x 500gm + 1x 250gm
        const totalGrams = Math.round(qty * targetGrams);
        const tubParts = decomposeGrams(totalGrams, flavourVariants);
        warnings.push(
          `Shrikhand Tub (${displayFlavour}): ${totalGrams}g is not a single tub size — split into standard tub sizes.`
        );
        for (const tp of tubParts) {
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'shrikhand_tub',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: tp.variant.sizeLabel,
            sku: tp.variant.sku,
            qty: tp.qty,
            unitPriceCents: tp.variant.priceCents,
            lineTotalCents: tp.qty * tp.variant.priceCents,
            isProrated: false,
          });
        }
      }
      continue;
    }

    // 4. ShriMisu™ (Cups vs Small/Medium Jar vs Small/Large Tub)
    if (product.productKey === 'shrimisu') {
      const formatKey = req.formatKey || 'cups';
      if (formatKey !== 'cups') {
        const target = flavourVariants.find((v) => v.formatKey === formatKey);
        if (!target) {
          unmatched.push({
            index: idx,
            raw: req.rawSegment || `ShriMisu ${displayFlavour} (${formatKey})`,
            reason: `ShriMisu™ (${displayFlavour}) does not have size "${formatKey}".`,
          });
          continue;
        }
        const count = Math.max(1, Math.round(qty));
        lineItems.push({
          id: `line_${lineItems.length + 1}`,
          productKey: 'shrimisu',
          productTitle: product.title,
          flavourKey,
          flavourLabel: displayFlavour,
          variantLabel: target.sizeLabel,
          sku: target.sku,
          qty: count,
          unitPriceCents: target.priceCents,
          lineTotalCents: count * target.priceCents,
          isProrated: false,
        });
        continue;
      }

      // ShriMisu Cups
      const cupVariants = flavourVariants.filter((v) => v.formatKey === 'cups');
      if (req.unitMode === 'pack' && req.packSize) {
        const exactPack = cupVariants.find((v) => v.packSize === Number(req.packSize));
        if (exactPack) {
          const count = Math.max(1, Math.round(qty));
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'shrimisu',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: exactPack.sizeLabel,
            sku: exactPack.sku,
            qty: count,
            piecesTotal: count * exactPack.packSize,
            unitPriceCents: exactPack.priceCents,
            lineTotalCents: count * exactPack.priceCents,
            isProrated: false,
          });
          continue;
        }
      }

      const cupCount =
        req.unitMode === 'pack' && req.packSize
          ? Math.max(1, Math.round(qty * Number(req.packSize)))
          : Math.max(1, Math.round(qty));

      if (cupCount < 4) {
        warnings.push(
          `ShriMisu™ Cups (${displayFlavour}): Smallest listed pack is 4 cups (ordered ${cupCount}; priced pro-rata).`
        );
      }

      const cupBreakdown = decomposePieces(cupCount, cupVariants, {
        preferExactZeroRemainder: true,
      });

      for (const part of cupBreakdown) {
        if (part.type === 'pack') {
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'shrimisu',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: part.variant.sizeLabel,
            sku: part.variant.sku,
            qty: part.qty,
            piecesTotal: part.qty * part.piecesEach,
            unitPriceCents: part.unitPriceCents,
            lineTotalCents: part.lineTotalCents,
            isProrated: false,
          });
        } else {
          lineItems.push({
            id: `line_${lineItems.length + 1}`,
            productKey: 'shrimisu',
            productTitle: product.title,
            flavourKey,
            flavourLabel: displayFlavour,
            variantLabel: `Single Cup (pro-rated from ${part.baseVariant.sizeLabel} @ ${formatAud(part.baseVariant.priceCents)}/${part.baseVariant.packSize})`,
            sku: `${part.baseVariant.sku}-SINGLE`,
            qty: part.qty,
            piecesTotal: part.qty,
            unitPriceCents: part.unitPriceCents,
            lineTotalCents: part.lineTotalCents,
            isProrated: true,
          });
        }
      }
      continue;
    }

    // 5. Nut Bars (Pack of 10)
    if (product.productKey === 'nut_bars') {
      const packVariant = flavourVariants[0];
      if (req.unitMode === 'pieces') {
        const pieces = Math.max(1, Math.round(qty));
        const breakdown = decomposePieces(pieces, [packVariant]);
        for (const part of breakdown) {
          if (part.type === 'pack') {
            lineItems.push({
              id: `line_${lineItems.length + 1}`,
              productKey: 'nut_bars',
              productTitle: 'Nut Bars',
              flavourKey,
              flavourLabel: displayFlavour,
              variantLabel: `Pack of ${packVariant.packSize}`,
              sku: packVariant.sku,
              qty: part.qty,
              piecesTotal: part.qty * packVariant.packSize,
              unitPriceCents: part.unitPriceCents,
              lineTotalCents: part.lineTotalCents,
              isProrated: false,
            });
          } else {
            lineItems.push({
              id: `line_${lineItems.length + 1}`,
              productKey: 'nut_bars',
              productTitle: 'Nut Bars',
              flavourKey,
              flavourLabel: displayFlavour,
              variantLabel: `Single Bar (pro-rated from Pack of ${packVariant.packSize})`,
              sku: `${packVariant.sku}-SINGLE`,
              qty: part.qty,
              piecesTotal: part.qty,
              unitPriceCents: part.unitPriceCents,
              lineTotalCents: part.lineTotalCents,
              isProrated: true,
            });
          }
        }
      } else {
        const packs = Math.max(1, Math.round(qty));
        lineItems.push({
          id: `line_${lineItems.length + 1}`,
          productKey: 'nut_bars',
          productTitle: 'Nut Bars',
          flavourKey,
          flavourLabel: displayFlavour,
          variantLabel: `Pack of ${packVariant.packSize}`,
          sku: packVariant.sku,
          qty: packs,
          piecesTotal: packs * packVariant.packSize,
          unitPriceCents: packVariant.priceCents,
          lineTotalCents: packs * packVariant.priceCents,
          isProrated: false,
        });
      }
    }
  }

  if (totalCannoliPieces > 0 && totalCannoliPieces < MIN_CANNOLI_ORDER_PIECES) {
    warnings.unshift(
      `Minimum cannoli order is ${MIN_CANNOLI_ORDER_PIECES} pieces (this order currently has ${totalCannoliPieces} cannoli${totalCannoliPieces === 1 ? '' : 's'}).`
    );
  }

  const subtotalCents = lineItems.reduce((sum, li) => sum + li.lineTotalCents, 0);

  const quote = {
    currency: catalog.currency || 'AUD',
    catalogSource: catalog.source,
    catalogFetchedAt: catalog.fetchedAt,
    lineItems,
    totalCannoliPieces,
    meetsCannoliMinimum: totalCannoliPieces === 0 || totalCannoliPieces >= MIN_CANNOLI_ORDER_PIECES,
    subtotalCents,
    totalCents: subtotalCents,
    formattedTotal: formatAud(subtotalCents),
    warnings,
    unmatched,
  };

  quote.whatsappMessage = formatWhatsAppQuote(quote);
  return quote;
}

export function formatWhatsAppQuote(quote) {
  if (!quote.lineItems.length) {
    const errText = quote.unmatched.length
      ? quote.unmatched.map((u) => `• ${u.reason}`).join('\n')
      : 'Could not identify any menu items in that message.';
    return `⚠️ *Could not calculate quote*\n${errText}`;
  }

  const lines = ['*The Cannoliwalla — Order Quote*', ''];
  for (const li of quote.lineItems) {
    const titlePart = li.flavourLabel ? `${li.productTitle} — ${li.flavourLabel}` : li.productTitle;
    const unitNote = li.qty > 1 ? ` (${li.qty} × ${formatAud(li.unitPriceCents)})` : '';
    lines.push(`• ${li.qty}× *${titlePart}* [${li.variantLabel}]${unitNote}: *${formatAud(li.lineTotalCents)}*`);
  }

  lines.push('');
  lines.push(`*Total: ${quote.formattedTotal} AUD*`);
  lines.push('_(Excludes delivery if applicable)_');

  if (quote.warnings.length > 0) {
    lines.push('');
    lines.push('*Notes:*');
    for (const w of quote.warnings) {
      lines.push(`⚠️ ${w}`);
    }
  }
  if (quote.unmatched.length > 0) {
    lines.push('');
    lines.push('*Needs Clarification:*');
    for (const u of quote.unmatched) {
      lines.push(`❓ ${u.reason}`);
    }
  }

  return lines.join('\n');
}
