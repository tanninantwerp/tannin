'use client';

import { useEffect, useState } from 'react';
import { fetchMenu } from '@tannin/supabase';
import { AFTERHOURS_STRAPLINE, formatPrice, type MenuItem } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { Logo, PrintToolbar, QrBlock } from '@/components/print/kit';

export default function NightPrint() {
  const [items, setItems] = useState<MenuItem[] | null>(null);

  useEffect(() => {
    fetchMenu(getDb())
      .then((all) =>
        // Every afterhours section, in admin order, as one flat list - the card
        // is a single run of dishes, not headed sections.
        setItems(
          all
            .filter((s) => s.service === 'afterhours')
            .flatMap((s) => s.items)
            .filter((i) => !i.soldOut),
        ),
      )
      .catch(() => setItems([]));
  }, []);

  const anyCrackers = (items ?? []).some((i) => i.withCrackers);

  /** One A5 card: the left or the right half of the sheet. */
  function face(list: MenuItem[], key: number) {
    return (
      <div
        key={key}
        style={{
          width: '148.5mm',
          height: '210mm',
          boxSizing: 'border-box',
          padding: '10mm 12mm',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ marginBottom: '8mm' }}>
          <Logo />
        </div>
        <p className="strapline" style={{ marginBottom: '8mm', textAlign: 'center' }}>
          The afterhours menu - {AFTERHOURS_STRAPLINE}
        </p>

        {/* Centered and spread down the page, as on the printed card. */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-evenly',
            textAlign: 'center',
          }}
        >
          {list.map((item) => (
            <div key={item.id}>
              <div className="dish-line" style={{ justifyContent: 'center' }}>
                <span>
                  {item.name}
                  {item.withCrackers ? ' *' : ''}
                </span>
                <span className="dish-price">{formatPrice(item.price)}</span>
              </div>
              {item.note && (
                <div className="dish-note" style={{ marginTop: '2px' }}>
                  {item.note}
                </div>
              )}
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '8mm',
            marginTop: '6mm',
          }}
        >
          {anyCrackers ? (
            <p className="foot-box" style={{ maxWidth: '78mm' }}>
              * These afterhours dishes will be served with crackers
            </p>
          ) : (
            <span />
          )}
          <QrBlock size={84} />
        </div>
      </div>
    );
  }

  return (
    <>
      <style>{`@page { size: A4 landscape; margin: 0; }`}</style>
      <PrintToolbar title="Afterhours (night) menu - two per sheet, cut in half" size="A4 landscape" />
      {items === null ? (
        <p style={{ color: '#f7f4ec' }} className="no-print">
          Loading the menu…
        </p>
      ) : (
        // One A4 landscape sheet with the A5 card twice, side by side: print,
        // cut down the middle, two menus.
        <div className="sheet" style={{ width: '297mm', height: '210mm', display: 'flex', position: 'relative' }}>
          {/* Screen-only guide showing where to cut; never printed. */}
          <div
            className="no-print"
            style={{ position: 'absolute', top: 0, bottom: 0, left: '148.5mm', borderLeft: '1px dashed var(--rule)' }}
          />
          {[0, 1].map((copy) => face(items, copy))}
        </div>
      )}
    </>
  );
}
