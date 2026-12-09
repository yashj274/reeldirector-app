// Admin analytics: Overview charts, Live (realtime), Funnel and Health (errors,
// performance, uptime, AI usage). Data comes from GET /api/admin/analytics.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { api } from '@/src/api';
import { theme } from '@/src/theme';

export type Report = any;

export function useAnalytics(days: number, refreshMs = 0) {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await api.adminAnalytics(days));
      setError('');
    } catch (cause: any) {
      setError(cause?.message || 'Could not load analytics.');
    } finally {
      setLoading(false);
    }
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!refreshMs) return undefined;
    const timer = setInterval(() => { void load(); }, refreshMs);
    return () => clearInterval(timer);
  }, [load, refreshMs]);
  return { report, loading, error, reload: load };
}

export function RangePicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <View style={styles.range}>
      {[1, 7, 30].map((value) => (
        <Pressable key={value} onPress={() => onChange(value)} style={[styles.rangeItem, days === value && styles.rangeOn]}
          accessibilityRole="button" accessibilityState={{ selected: days === value }} testID={`admin-range-${value}`}>
          <Text style={[styles.rangeText, days === value && styles.rangeTextOn]}>{value === 1 ? '24h' : `${value}d`}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function SetupNotice({ report }: { report: Report }) {
  if (report?.events_table_ready !== false) return null;
  return (
    <View style={styles.notice}>
      <Ionicons name="construct-outline" size={18} color={theme.color.warning} />
      <Text style={styles.noticeText}>
        One-time setup: paste supabase/app_events.sql into the Supabase SQL Editor. Until then, the dashboard shows
        signups, projects and exports only.
      </Text>
    </View>
  );
}

function Kpi({ label, value, sub }: { label: string; value: any; sub?: string }) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel} numberOfLines={1}>{label}</Text>
      <Text style={styles.kpiValue}>{value ?? '—'}</Text>
      {!!sub && <Text style={styles.kpiSub} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{title}</Text>{right}</View>
      {children}
    </View>
  );
}

function Bars({ data, valueKey, labelKey = 'day' }: { data: any[]; valueKey: string; labelKey?: string }) {
  const max = Math.max(1, ...data.map((row) => Number(row[valueKey]) || 0));
  const step = Math.max(1, Math.ceil(data.length / 6));
  return (
    <View>
      <View style={styles.bars}>
        {data.map((row) => {
          const value = Number(row[valueKey]) || 0;
          return (
            <View key={row[labelKey]} style={styles.barCol} accessibilityLabel={`${row[labelKey]}: ${value}`}>
              <View style={[styles.bar, { height: `${Math.max(value ? 4 : 1, (value / max) * 100)}%` }, !value && styles.barEmpty]} />
            </View>
          );
        })}
      </View>
      <View style={styles.barLabels}>
        {data.map((row, index) => (
          <Text key={row[labelKey]} style={styles.barLabel} numberOfLines={1}>
            {index % step === 0 ? String(row[labelKey]).slice(5) : ''}
          </Text>
        ))}
      </View>
      <Text style={styles.muted}>Peak {max}</Text>
    </View>
  );
}

function ListRows({ rows, empty }: { rows: [string, any][]; empty: string }) {
  if (!rows.length) return <Text style={styles.muted}>{empty}</Text>;
  return (
    <View style={styles.card}>
      {rows.map(([label, value], index) => (
        <View key={`${label}-${index}`} style={[styles.listRow, index === rows.length - 1 && { borderBottomWidth: 0 }]}>
          <Text style={styles.listLabel} numberOfLines={1}>{label}</Text>
          <Text style={styles.listValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function Loading({ error, onRetry }: { error: string; onRetry: () => void }) {
  return error ? (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>{error}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button"><Text style={styles.link}>Try again</Text></Pressable>
    </View>
  ) : <View style={styles.center}><ActivityIndicator color={theme.color.brand} /></View>;
}

const ms = (value?: number | null) => value == null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${value}ms`;
const num = (value?: number | null) => value == null ? '—' : value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value);
const time = (value?: string) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};
const EVENT_LABELS: Record<string, string> = {
  screen: 'Screen views', app_open: 'App opens', project_created: 'Projects created', scan_completed: 'Scans',
  storyboard_completed: 'Shot lists', recording_completed: 'Takes recorded', editor_opened: 'Editor opens',
  export_completed: 'Exports', export_started: 'Exports started',
};

// ---------------- Overview ----------------
export function OverviewAnalytics() {
  const [days, setDays] = useState(7);
  const { report, error, reload } = useAnalytics(days);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>Analytics</Text><RangePicker days={days} onChange={setDays} /></View>
      {!report ? <Loading error={error} onRetry={reload} /> : <>
        <SetupNotice report={report} />
        <View style={styles.kpis}>
          <Kpi label="ACTIVE USERS" value={report.overview.active_users} sub={`${report.overview.sessions} sessions`} />
          <Kpi label="NEW SIGNUPS" value={report.overview.new_users} sub={`${report.overview.total_users} total`} />
          <Kpi label="PROJECTS" value={report.overview.projects_created} sub="created" />
          <Kpi label="EXPORTS" value={report.overview.exports_completed} sub={`${report.overview.exports_failed} failed`} />
        </View>
        <Section title="Daily active users"><Bars data={report.visitors.days} valueKey="active" /></Section>
        <Section title="Daily signups"><Bars data={report.visitors.days} valueKey="signups" /></Section>
        <Section title="Platforms">
          <ListRows rows={Object.entries(report.visitors.platforms).map(([k, v]) => [k === 'ios' ? 'iPhone app' : k === 'android' ? 'Android app' : 'Web app', v])} empty="No visits yet." />
        </Section>
        <Section title="Traffic sources (visits)">
          <ListRows rows={report.traffic.sources} empty="No visits recorded yet." />
        </Section>
        <Section title="AI traffic" right={<Text style={styles.muted}>{report.traffic.ai_share}% of visits</Text>}>
          <View style={styles.kpis}>
            <Kpi label="FROM AI ASSISTANTS" value={report.traffic.ai_visits} sub={`of ${report.traffic.visits} visits`} />
          </View>
          <Bars data={report.traffic.ai_days} valueKey="visits" />
          <ListRows rows={report.traffic.ai_sources} empty="No visits from ChatGPT, Perplexity, Claude, Gemini or other assistants yet." />
          <Text style={styles.muted}>Visits that arrived from an AI assistant&apos;s link (or a link tagged utm_source=chatgpt etc.).</Text>
        </Section>
        <Section title="Retention (weekly, by signup week)">
          <View style={styles.card}>
            {report.retention.map((row: any) => (
              <View key={row.week} style={styles.retRow}>
                <Text style={styles.retWeek}>{row.week.slice(5)}</Text>
                <Text style={styles.retUsers}>{row.users}</Text>
                {row.weeks.map((pct: number | null, index: number) => (
                  <View key={index} style={[styles.retCell, pct ? { backgroundColor: theme.color.brand, opacity: Math.max(0.3, pct / 100) } : null]}>
                    <Text style={styles.retPct}>{pct == null ? '' : `${pct}%`}</Text>
                  </View>
                ))}
              </View>
            ))}
            <Text style={styles.muted}>Each cell: % of that week&apos;s signups who came back in week 1, 2, 3…</Text>
          </View>
        </Section>
        <Section title="Top screens">
          <ListRows rows={report.visitors.top_screens} empty="No screen views yet." />
        </Section>
        <Section title="Events">
          <ListRows rows={report.events.map(([name, count]: [string, number]) => [EVENT_LABELS[name] || name.replace(/_/g, ' '), count])} empty="No events yet." />
        </Section>
      </>}
    </View>
  );
}

// ---------------- Live ----------------
export function LivePanel() {
  const { report, error, reload, loading } = useAnalytics(1, 15000);
  if (!report) return <Loading error={error} onRetry={reload} />;
  const live = report.realtime;
  return (
    <View style={{ gap: 12 }}>
      <SetupNotice report={report} />
      <View style={styles.liveHero}>
        <View style={styles.liveDot} />
        <Text style={styles.liveNumber} testID="admin-live-count">{live.active_now}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>active right now</Text>
          <Text style={styles.muted}>{live.users_now} signed-in users in the last 5 minutes · updates every 15s{loading ? ' …' : ''}</Text>
        </View>
      </View>
      <Section title="Where they are"><ListRows rows={live.screens} empty="Nobody is in the app right now." /></Section>
      <Section title="Latest activity">
        <ListRows rows={live.feed.map((e: any) => [`${time(e.at)} · ${EVENT_LABELS[e.name] || e.name.replace(/_/g, ' ')}${e.detail ? ` · ${e.detail}` : ''}`, e.platform])} empty="No activity yet." />
      </Section>
    </View>
  );
}

// ---------------- Funnel ----------------
export function FunnelPanel() {
  const [days, setDays] = useState(30);
  const { report, error, reload } = useAnalytics(days);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>From first open to export</Text><RangePicker days={days} onChange={setDays} /></View>
      {!report ? <Loading error={error} onRetry={reload} /> : <>
        <SetupNotice report={report} />
        <View style={styles.card}>
          {report.funnel.map((step: any, index: number) => {
            const previous = index ? report.funnel[index - 1].users : 0;
            const drop = index && previous ? Math.round(100 - (100 * step.users) / previous) : 0;
            return (
              <View key={step.label} style={styles.funnelRow}>
                <View style={styles.funnelHead}>
                  <Text style={styles.listLabel}>{index + 1}. {step.label}</Text>
                  <Text style={styles.listValue}>{step.users} · {step.percent}%</Text>
                </View>
                <View style={styles.funnelTrack}><View style={[styles.funnelFill, { width: `${Math.max(2, step.percent)}%` }]} /></View>
                {index > 0 && drop > 0 && <Text style={styles.drop}>−{drop}% from the step before</Text>}
              </View>
            );
          })}
        </View>
        <Text style={styles.muted}>Counts unique users who reached each step in the period. The biggest drop is where to improve first.</Text>
      </>}
    </View>
  );
}

// ---------------- Health ----------------
export function HealthPanel({ services, serviceLabels }: { services?: Record<string, boolean>; serviceLabels: Record<string, string> }) {
  const [days, setDays] = useState(7);
  const { report, error, reload } = useAnalytics(days);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>Health</Text><RangePicker days={days} onChange={setDays} /></View>
      {!report ? <Loading error={error} onRetry={reload} /> : <HealthBody report={report} services={services} serviceLabels={serviceLabels} />}
    </View>
  );
}

function HealthBody({ report, services, serviceLabels }: { report: Report; services?: Record<string, boolean>; serviceLabels: Record<string, string> }) {
  const { errors, performance, uptime } = report.health;
  const ai = report.ai_usage;
  return <>
    <SetupNotice report={report} />
    <View style={styles.kpis}>
      <Kpi label="ERRORS" value={errors.total} sub={`last ${report.days === 1 ? '24h' : `${report.days} days`}`} />
      <Kpi label="SERVER UP FOR" value={uptime.uptime_minutes == null ? '—' : uptime.uptime_minutes >= 120 ? `${Math.floor(uptime.uptime_minutes / 60)}h` : `${uptime.uptime_minutes}m`} sub={`${uptime.restarts} restarts`} />
      <Kpi label="APP OPENS IN" value={ms(performance.app_load_p50_ms)} sub={`slowest 5%: ${ms(performance.app_load_p95_ms)}`} />
      <Kpi label="EXPORT TAKES" value={performance.export_p50_s == null ? '—' : `${performance.export_p50_s}s`} sub={`slowest 5%: ${performance.export_p95_s ?? '—'}s`} />
    </View>

    <Section title="Errors by type"><ListRows rows={errors.by_kind} empty="No errors. 🎉" /></Section>
    <Section title="Recent errors">
      <ListRows rows={errors.recent.slice(0, 15).map((e: any) => [`${time(e.at)} · ${e.kind}${e.detail ? ` · ${e.detail}` : ''}`, e.platform])} empty="No errors recorded." />
    </Section>

    <Section title="AI speed by task">
      {performance.ai.length ? (
        <View style={styles.card}>
          <View style={[styles.listRow, styles.tableHead]}>
            <Text style={[styles.cellWide, styles.muted]}>Task</Text><Text style={[styles.cell, styles.muted]}>Calls</Text>
            <Text style={[styles.cell, styles.muted]}>Typical</Text><Text style={[styles.cell, styles.muted]}>Slow 5%</Text><Text style={[styles.cell, styles.muted]}>Fails</Text>
          </View>
          {performance.ai.map((row: any) => (
            <View key={row.task} style={styles.listRow}>
              <Text style={[styles.cellWide, styles.listLabel]} numberOfLines={1}>{row.task.replace(/_/g, ' ')}</Text>
              <Text style={styles.cell}>{row.calls}</Text><Text style={styles.cell}>{ms(row.p50_ms)}</Text>
              <Text style={styles.cell}>{ms(row.p95_ms)}</Text>
              <Text style={[styles.cell, row.fail_rate > 10 && { color: theme.color.error }]}>{row.fail_rate}%</Text>
            </View>
          ))}
        </View>
      ) : <Text style={styles.muted}>No AI calls recorded yet.</Text>}
    </Section>

    <Section title="AI usage">
      <View style={styles.kpis}>
        <Kpi label="AI CALLS" value={num(ai.calls)} />
        <Kpi label="TOKENS IN / OUT" value={`${num(ai.tokens_in)} / ${num(ai.tokens_out)}`} />
        <Kpi label="EST. COST" value={ai.cost_usd == null ? '—' : `$${ai.cost_usd.toFixed(2)}`} sub={ai.cost_usd == null ? 'set AI_PRICE_<MODEL> on Render' : 'from token prices'} />
      </View>
      <ListRows rows={ai.models.map((m: any) => [m.model, `${m.calls} calls${m.cost_usd != null ? ` · $${m.cost_usd.toFixed(2)}` : ''}`])} empty="No AI usage yet." />
      <Text style={styles.muted}>Exact spend and remaining credits are on console.anthropic.com → Usage.</Text>
    </Section>

    <Section title="Server reachability (failed requests from the app)">
      <Bars data={uptime.unreachable_by_day} valueKey="count" />
      <Text style={styles.muted}>Spikes usually mean the free Render server was asleep or restarting. Server started {time(uptime.server_started_at)}.</Text>
    </Section>

    {services && (
      <Section title="Services">
        <ListRows rows={Object.entries(services).map(([key, ready]) => [serviceLabels[key] || key, ready ? 'Configured' : 'Needs setup'])} empty="" />
      </Section>
    )}
  </>;
}

const styles = StyleSheet.create({
  range: { flexDirection: 'row', padding: 3, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  rangeItem: { paddingHorizontal: 11, height: 28, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  rangeOn: { backgroundColor: theme.color.brand },
  rangeText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.sm },
  rangeTextOn: { color: theme.color.white },
  notice: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface2 },
  noticeText: { flex: 1, fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm, lineHeight: 18 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flexGrow: 1, flexBasis: '45%', padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  kpiLabel: { fontFamily: theme.font.textBold, color: theme.color.onSurface3, fontSize: theme.size.sm, letterSpacing: 0.8 },
  kpiValue: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.xxl, marginTop: 6 },
  kpiSub: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, marginTop: 2 },
  section: { gap: 8, marginTop: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionTitle: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.lg, flexShrink: 1 },
  bars: { height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: 3, padding: 10, borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 3, backgroundColor: theme.color.brand },
  barEmpty: { backgroundColor: theme.color.surface3 },
  barLabels: { flexDirection: 'row', gap: 3, paddingHorizontal: 10, marginTop: 4 },
  barLabel: { flex: 1, fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: 10 },
  card: { borderRadius: theme.radius.md, backgroundColor: theme.color.surface2, borderWidth: 1, borderColor: theme.color.border, paddingHorizontal: 12, paddingVertical: 4 },
  listRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.color.divider },
  listLabel: { flex: 1, fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.base },
  listValue: { fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.base },
  tableHead: { minHeight: 32 },
  cellWide: { flex: 2 },
  cell: { flex: 1, fontFamily: theme.font.text, color: theme.color.onSurface, fontSize: theme.size.sm, textAlign: 'right' },
  retRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  retWeek: { width: 44, fontFamily: theme.font.text, color: theme.color.onSurface2, fontSize: theme.size.sm },
  retUsers: { width: 30, fontFamily: theme.font.textBold, color: theme.color.onSurface, fontSize: theme.size.sm },
  retCell: { flex: 1, height: 26, borderRadius: 4, backgroundColor: theme.color.surface3, alignItems: 'center', justifyContent: 'center' },
  retPct: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: 10 },
  funnelRow: { paddingVertical: 9, gap: 6 },
  funnelHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  funnelTrack: { height: 10, borderRadius: 5, backgroundColor: theme.color.surface3, overflow: 'hidden' },
  funnelFill: { height: '100%', borderRadius: 5, backgroundColor: theme.color.brand },
  drop: { fontFamily: theme.font.text, color: theme.color.warning, fontSize: theme.size.sm },
  liveHero: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: theme.radius.lg, backgroundColor: theme.color.brandTint, borderWidth: 1, borderColor: theme.color.brand },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.color.brand },
  liveNumber: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: 44 },
  muted: { fontFamily: theme.font.text, color: theme.color.onSurface3, fontSize: theme.size.sm, lineHeight: 18 },
  link: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm },
  errorBox: { padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.errorTint, borderWidth: 1, borderColor: theme.color.errorBorder, gap: 6 },
  errorText: { fontFamily: theme.font.text, color: theme.color.error, fontSize: theme.size.base },
  center: { alignItems: 'center', justifyContent: 'center', padding: 30 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: theme.radius.md, backgroundColor: theme.color.brand },
  buttonText: { fontFamily: theme.font.textBold, color: theme.color.white, fontSize: theme.size.base },
  alertRow: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.color.divider },
  alertDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});


// ---------------- Revenue ----------------
const PLAN_LABELS: Record<string, string> = { free: 'Free', pro: 'Pro', business: 'Business' };

export function RevenuePanel() {
  const [days, setDays] = useState(30);
  const { report, error, reload } = useAnalytics(days);
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>Revenue</Text><RangePicker days={days} onChange={setDays} /></View>
      {!report ? <Loading error={error} onRetry={reload} /> : <RevenueBody report={report} />}
    </View>
  );
}

function RevenueBody({ report }: { report: Report }) {
  const revenue = report.revenue;
  const inr = revenue.totals.INR || 0;
  const others = Object.entries(revenue.totals).filter(([currency]) => currency !== 'INR');
  return <>
    {!revenue.payments_enabled && (
      <View style={styles.notice}>
        <Ionicons name="card-outline" size={18} color={theme.color.brand} />
        <Text style={styles.noticeText}>Payments are not added yet, so revenue is ₹0. Plans below are live; revenue fills in automatically once payments are connected.</Text>
      </View>
    )}
    <View style={styles.kpis}>
      <Kpi label="REVENUE" value={`₹${inr.toLocaleString('en-IN')}`} sub={others.length ? others.map(([c, v]) => `${c} ${v}`).join(' · ') : `last ${report.days} days`} />
      <Kpi label="PAYING USERS" value={revenue.paying_users} sub={`${revenue.payments} payments`} />
      <Kpi label="ON PAID PLANS" value={revenue.paid_users} sub={`of ${report.overview.total_users} users`} />
      <Kpi label="CONVERSION" value={report.overview.total_users ? `${Math.round((100 * revenue.paid_users) / report.overview.total_users)}%` : '—'} sub="free → paid" />
    </View>
    <Section title="Daily revenue (₹)"><Bars data={revenue.days} valueKey="amount" /></Section>
    <Section title="Users by plan">
      <ListRows rows={revenue.plans.map(([plan, count]: [string, number]) => [PLAN_LABELS[plan] || plan, count])} empty="No users yet." />
    </Section>
  </>;
}

// ---------------- Alerts ----------------
export function AlertsPanel() {
  const { report, error, reload } = useAnalytics(7, 60000);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const test = async () => {
    setTesting(true);
    setMessage('');
    try {
      const result = await api.adminTestAlert();
      const failed = Object.entries(result.errors || {});
      setMessage(failed.length ? `Some channels failed: ${failed.map(([k, v]) => `${k}: ${v}`).join('; ')}` : 'Test alert sent. Check your phone and inbox.');
      void reload();
    } catch (cause: any) {
      setMessage(cause?.message || 'Could not send a test alert.');
    } finally {
      setTesting(false);
    }
  };
  if (!report) return <Loading error={error} onRetry={reload} />;
  const channels = report.alert_channels || {};
  return (
    <View style={{ gap: 12 }}>
      <SetupNotice report={report} />
      <Section title="Where alerts go">
        <ListRows rows={[
          ['Admin → Alerts (this tab)', 'On'],
          ['Telegram', channels.telegram ? 'On' : 'Not set up'],
          ['Email', channels.email ? 'On' : 'Not set up'],
        ]} empty="" />
        <Pressable onPress={() => void test()} disabled={testing} style={[styles.button, testing && { opacity: 0.5 }]} accessibilityRole="button" testID="admin-test-alert">
          {testing ? <ActivityIndicator color={theme.color.white} size="small" /> : <Ionicons name="notifications-outline" size={18} color={theme.color.white} />}
          <Text style={styles.buttonText}>Send a test alert</Text>
        </Pressable>
        {!!message && <Text style={styles.muted}>{message}</Text>}
      </Section>
      <Section title="You are alerted when">
        <ListRows rows={[
          ['Errors spike (10+ in 15 minutes)', 'High'],
          ['People cannot reach the server', 'High'],
          ['AI calls are failing (30%+)', 'High'],
          ['An export fails', 'Medium'],
          ['The server keeps restarting', 'Medium'],
        ]} empty="" />
        <Text style={styles.muted}>Checked every 5 minutes; the same alert is not repeated within an hour.</Text>
      </Section>
      <Section title="Recent alerts">
        {report.alerts.length ? (
          <View style={styles.card}>
            {report.alerts.map((alert: any, index: number) => (
              <View key={`${alert.at}-${index}`} style={styles.alertRow}>
                <View style={[styles.alertDot, alert.level === 'high' ? { backgroundColor: theme.color.error } : { backgroundColor: theme.color.warning }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.listValue}>{alert.title}</Text>
                  {!!alert.detail && <Text style={styles.muted}>{alert.detail}</Text>}
                  <Text style={styles.muted}>{time(alert.at)}{alert.sent?.length ? ` · sent to ${alert.sent.join(', ')}` : ''}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : <Text style={styles.muted}>No alerts in the last 7 days.</Text>}
      </Section>
    </View>
  );
}
