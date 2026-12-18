import { useState, useEffect, useCallback } from 'react';
import { supabase, unwrap } from '@/lib/supabase';
import { monthStart, monthEnd } from '@/lib/format';
import { useAuth } from '@/lib/AuthContext';

// period = { start, end } (mês ou fatura); monthDate = mês de referência (para os gastos fixos).
// monthSources = origens de receita que contam pelo mês do recebimento (só no modo fatura).
export function useFinanceData(period, monthDate, monthSources = []) {
  const { user } = useAuth();
  const [dailyExpenses, setDailyExpenses] = useState([]);
  const [fixedExpenses, setFixedExpenses] = useState([]);
  const [incomes, setIncomes] = useState([]);
  const [paidMap, setPaidMap] = useState({}); // { fixed_id: 'AAAA-MM-DD' pago em }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const start = period?.start;
  const end = period?.end;
  const mStart = monthDate ? monthStart(monthDate) : null;
  const mEnd = monthDate ? monthEnd(monthDate) : null;
  const bySourceMonth = period?.mode === 'invoice' && monthSources.length > 0;
  const sourcesKey = bySourceMonth ? [...monthSources].sort().join(',') : '';

  // Receitas do período. No modo fatura, as origens escolhidas (ex.: Vale) entram pelo
  // mês em que foram recebidas: o vale de 20/dez conta na Fatura dez (que fecha em dezembro).
  const loadIncomes = useCallback(async () => {
    const base = () => supabase.from('incomes').select('*').eq('user_id', user.id).order('date', { ascending: false });
    if (!sourcesKey) return unwrap(base().gte('date', start).lte('date', end));
    const sources = sourcesKey.split(',');
    const [inRange, byMonth] = await Promise.all([
      unwrap(base().gte('date', start).lte('date', end)),
      unwrap(base().in('source', sources).gte('date', mStart).lte('date', mEnd)),
    ]);
    return [...inRange.filter((e) => !sources.includes(e.source)), ...byMonth].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [user?.id, start, end, mStart, mEnd, sourcesKey]);

  const load = useCallback(async () => {
    if (!user?.id || !start || !end) return;
    try {
      const [d, f, i] = await Promise.all([
        unwrap(supabase.from('daily_expenses').select('*').eq('user_id', user.id).gte('date', start).lte('date', end).order('date', { ascending: false })),
        // Gasto fixo conta uma vez por mês/fatura: se começou até esse mês e não terminou antes dele.
        unwrap(supabase.from('fixed_expenses').select('*').eq('user_id', user.id).lte('start_month', mEnd).or(`end_month.is.null,end_month.gte.${mStart}`).order('due_day')),
        loadIncomes(),
      ]);
      setDailyExpenses(d);
      setFixedExpenses(f);
      setIncomes(i);
      setError(null);
      // Gastos fixos pagos neste período (se o banco ainda não tiver a tabela, segue sem).
      const { data: pays } = await supabase.from('fixed_payments').select('fixed_id, paid_on').eq('user_id', user.id).eq('period', mStart);
      setPaidMap(Object.fromEntries((pays || []).map((p) => [p.fixed_id, p.paid_on])));
    } catch (e) {
      setError(e.message || 'Erro ao carregar os dados');
    } finally {
      setLoading(false);
    }
  }, [user?.id, start, end, mStart, mEnd, loadIncomes]);

  useEffect(() => {
    load();
  }, [load]);

  // Atualiza ao voltar para o app (ex.: depois de lançar pelo Atalho do iPhone).
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  // Marca/desmarca um gasto fixo como pago neste período.
  const togglePaid = async (fixedId) => {
    if (paidMap[fixedId]) {
      await unwrap(supabase.from('fixed_payments').delete().eq('fixed_id', fixedId).eq('period', mStart));
      setPaidMap((m) => {
        const n = { ...m };
        delete n[fixedId];
        return n;
      });
    } else {
      const paidOn = new Date();
      const iso = `${paidOn.getFullYear()}-${String(paidOn.getMonth() + 1).padStart(2, '0')}-${String(paidOn.getDate()).padStart(2, '0')}`;
      await unwrap(supabase.from('fixed_payments').insert({ user_id: user.id, fixed_id: fixedId, period: mStart, paid_on: iso }));
      setPaidMap((m) => ({ ...m, [fixedId]: iso }));
    }
  };

  return { dailyExpenses, fixedExpenses, incomes, paidMap, togglePaid, loading, error, reload: load };
}
