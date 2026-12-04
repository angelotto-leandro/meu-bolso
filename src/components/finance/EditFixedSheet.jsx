import React, { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, unwrap } from '@/lib/supabase';
import { useIsMobile } from '@/hooks/use-mobile';
import { formatBRL, parseAmount, monthStart } from '@/lib/format';
import { allCategoryNames } from '@/lib/categories';
import { newGroupId } from '@/lib/installments';
import { PAYMENT_METHODS, PAYMENT_ORDER } from '@/components/finance/PaymentBadge';
import { cn } from '@/lib/utils';
import { Loader2, TrendingUp, Eraser } from 'lucide-react';

const toInput = (n) => (n == null ? '' : String(Number(n).toFixed(2)).replace('.', ','));

function Chips({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'px-2.5 py-1 rounded-full text-xs border transition-colors',
            value === o.value ? 'bg-brand text-on-brand border-brand font-semibold' : 'border-border text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Editar gasto fixo. Mudança de VALOR pergunta se é reajuste (daqui para frente)
// ou correção (todos os meses). O reajuste encerra o gasto antigo no período anterior
// e cria um novo a partir do período atual, preservando o histórico.
export default function EditFixedSheet({ entry, onOpenChange, customCategories = [], monthDate, periodLabel, onSaved }) {
  const isMobile = useIsMobile();
  const open = !!entry;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [category, setCategory] = useState('');
  const [payment, setPayment] = useState('debito');
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!entry) return;
    const r = entry.row;
    setName(r.name || '');
    setAmount(toInput(r.amount));
    setDueDay(String(r.due_day || ''));
    setCategory(r.category || '');
    setPayment(r.payment_method || 'debito');
    setAsk(false);
    setError('');
    setSaving('');
  }, [entry]);

  if (!entry) return null;
  const row = entry.row;
  const value = parseAmount(amount);
  const day = Number(dueDay);
  const missing = [!name.trim() && 'o nome', !(value > 0) && 'o valor', !(day >= 1 && day <= 31) && 'o dia do vencimento'].filter(Boolean);
  const amountChanged = value > 0 && Math.abs(value - Number(row.amount)) >= 0.005;
  const periodKey = monthDate ? monthStart(monthDate) : null;
  const startedBefore = periodKey && row.start_month < periodKey; // tem histórico antes deste período

  const categories = ['', ...allCategoryNames(customCategories)];
  if (category && !categories.includes(category)) categories.push(category);

  const done = () => {
    onOpenChange(false);
    onSaved?.();
  };

  const base = () => ({
    name: name.trim(),
    due_day: day,
    category: category || null,
    payment_method: payment,
  });

  const run = async (mode) => {
    setSaving(mode);
    setError('');
    try {
      if (mode === 'reajuste' && startedBefore) {
        const prev = new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1);
        const newId = newGroupId();
        // 1) o gasto antigo vai até o período anterior, com o valor antigo
        await unwrap(supabase.from('fixed_expenses').update({ ...base(), end_month: monthStart(prev) }).eq('id', row.id));
        // 2) o novo começa neste período, com o valor novo
        await unwrap(
          supabase.from('fixed_expenses').insert({ id: newId, ...base(), amount: value, start_month: periodKey, end_month: row.end_month || null })
        );
        // 3) "pago" deste período em diante passa para o gasto novo
        await supabase.from('fixed_payments').update({ fixed_id: newId }).eq('fixed_id', row.id).gte('period', periodKey);
      } else {
        await unwrap(supabase.from('fixed_expenses').update({ ...base(), amount: value }).eq('id', row.id));
      }
      setSaving('');
      done();
    } catch (err) {
      setError(err.message || 'Não foi possível salvar.');
      setSaving('');
    }
  };

  const save = (e) => {
    e.preventDefault();
    if (missing.length) return setError(`Falta preencher ${missing.join(', ').replace(/, ([^,]*)$/, ' e $1')}.`);
    // Valor mudou e o gasto tem histórico antes deste período: perguntar como aplicar.
    if (amountChanged && startedBefore) return setAsk(true);
    run('tudo');
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={isMobile ? 'bottom' : 'right'} className={cn('p-0 flex flex-col', isMobile ? 'max-h-[92vh] rounded-t-2xl' : 'w-full sm:max-w-md')}>
        <SheetHeader className="p-4 pb-3 pr-12 border-b border-border text-left space-y-1">
          <SheetTitle className="text-base font-display">Editar gasto fixo</SheetTitle>
          <SheetDescription className="text-xs">Para encerrar ou excluir, use a lixeira na lista de gastos fixos.</SheetDescription>
        </SheetHeader>

        <form onSubmit={save} noValidate className="flex-1 overflow-y-auto p-4 space-y-4 pb-safe">
          <div>
            <Label htmlFor="fx-name" className="label-eyebrow text-muted-foreground mb-1.5 block">Nome</Label>
            <Input id="fx-name" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} className="h-11" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fx-amount" className="label-eyebrow text-muted-foreground mb-1.5 block">Valor</Label>
              <Input id="fx-amount" type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => { setAmount(e.target.value); setAsk(false); setError(''); }} className="h-11 tnum text-lg font-semibold" />
            </div>
            <div>
              <Label htmlFor="fx-day" className="label-eyebrow text-muted-foreground mb-1.5 block">Dia do venc.</Label>
              <Input id="fx-day" type="number" inputMode="numeric" min="1" max="31" value={dueDay} onChange={(e) => { setDueDay(e.target.value); setError(''); }} className="h-11 tnum" />
            </div>
          </div>
          <div>
            <p className="label-eyebrow text-muted-foreground mb-1.5">Categoria</p>
            <Chips options={categories.map((c) => ({ value: c, label: c || 'Sem categoria' }))} value={category} onChange={setCategory} />
          </div>
          <div>
            <p className="label-eyebrow text-muted-foreground mb-1.5">Forma de pagamento</p>
            <Chips options={PAYMENT_ORDER.map((m) => ({ value: m, label: PAYMENT_METHODS[m].label }))} value={payment} onChange={setPayment} />
          </div>

          {error && <p className="text-sm font-medium text-expense">{error}</p>}

          {ask ? (
            <div className="rounded-xl border border-brand/40 bg-card p-3 space-y-2.5">
              <p className="text-sm text-foreground">
                O valor mudou de <b className="tnum">{formatBRL(row.amount)}</b> para <b className="tnum">{formatBRL(value)}</b>. Como aplicar?
              </p>
              <Button type="button" onClick={() => run('reajuste')} disabled={!!saving} className="w-full h-auto py-2.5 flex-col items-start gap-0.5 whitespace-normal text-left bg-brand hover:bg-brand-strong text-on-brand">
                <span className="flex items-center gap-2 font-semibold">{saving === 'reajuste' ? <Loader2 className="animate-spin" /> : <TrendingUp />} A partir de {periodLabel} (reajuste)</span>
                <span className="text-[11px] font-normal opacity-90">Os meses anteriores continuam com {formatBRL(row.amount)}.</span>
              </Button>
              <Button type="button" variant="outline" onClick={() => run('tudo')} disabled={!!saving} className="w-full h-auto py-2.5 flex-col items-start gap-0.5 whitespace-normal text-left">
                <span className="flex items-center gap-2 font-semibold">{saving === 'tudo' ? <Loader2 className="animate-spin" /> : <Eraser />} Corrigir em todos os meses</span>
                <span className="text-[11px] font-normal text-muted-foreground">Use se o valor foi digitado errado.</span>
              </Button>
              <button type="button" onClick={() => setAsk(false)} className="w-full text-xs text-muted-foreground py-1">Voltar</button>
            </div>
          ) : (
            <Button type="submit" disabled={!!saving} className="w-full h-12 rounded-xl bg-brand hover:bg-brand-strong text-on-brand text-[15px] font-semibold shadow-lg shadow-brand/25 disabled:opacity-100">
              {saving ? <Loader2 className="animate-spin" /> : 'Salvar alterações'}
            </Button>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
