import type { SoldRow, SoldStats } from "@rs/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { buildAnswer, fetchedText, safeLink, type ConditionFilter } from "../src/answer-model";
import { serverCheck, api, type DataSource } from "../src/api";
import { ifScansOpen, scansClosedCopy } from "../src/server-gate";
import { useSession } from "../src/session";
import { useVerdictSettings } from "../src/settings";
import { colors, layout, radius, shadow, space, type, verdictTheme, type Call } from "../src/theme";
import {
  Button,
  Card,
  ChoiceChip,
  ErrorCard,
  FieldBox,
  type InputHandle,
  LedgerRow,
  NOT_AN_APPRAISAL,
  money,
  niceDate,
} from "../src/ui";

interface Loaded {
  words: string;
  stats: SoldStats;
  rows: SoldRow[];
  note: string | null;
  possiblyMore: boolean;
  fetchedAt: string | null;
  charged: boolean | null;
  lookbackDays: number;
  dataSource: DataSource;
  savedTag: number | null;
}

export default function Answer() {
  const { scanId, words, saved } = useLocalSearchParams<{ scanId: string; words?: string; saved?: string }>();
  const router = useRouter();
  const { settings } = useVerdictSettings();
  const { setEntitlement } = useSession();
  const [saveFailed, setSaveFailed] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tag, setTag] = useState("");
  const [condition, setCondition] = useState<ConditionFilter>("any");
  const [showList, setShowList] = useState<boolean | null>(null);
  const tagRef = useRef<InputHandle>(null);

  const load = useCallback(async () => {
    setError(null);
    setData(null);
    try {
      if (saved === "1") {
        const s = await api.scan(scanId);
        setData({
          words: s.name,
          stats: s.stats ?? { count: 0, median: null, low: null, high: null, mostRecentSale: null, wideSpread: false },
          rows: s.listings,
          note: s.note,
          possiblyMore: s.possiblyMore,
          fetchedAt: s.fetchedAt,
          charged: null,
          lookbackDays: s.lookbackDays ?? 90,
          dataSource: s.dataSource,
          savedTag: s.tagPrice,
        });
        if (s.tagPrice !== null) setTag(String(s.tagPrice));
      } else {
        // A price request is a scan request. It is sent only after a fresh server check says scans are open,
        // so a screen left open, or reached with a saved session, never prices against an older server.
        const gated = await ifScansOpen(serverCheck.recheck, (state) => api.price(state, scanId, words ?? ""));
        if (!gated.sent) {
          setError(scansClosedCopy(gated.server));
          return;
        }
        const r = gated.value;
        setEntitlement(r.entitlement);
        setData({
          words: r.words,
          stats: r.stats,
          rows: r.listings,
          note: r.note,
          possiblyMore: r.possiblyMore,
          fetchedAt: r.fetchedAt,
          charged: r.charged,
          lookbackDays: r.lookbackDays,
          dataSource: r.dataSource,
          savedTag: null,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  }, [scanId, words, saved]);

  useEffect(() => {
    void load();
  }, [load]);

  const tagNum = Number(tag.replace(/[^0-9.]/g, ""));
  const hasTag = tag.trim() !== "" && Number.isFinite(tagNum);
  const view = useMemo(
    () => (data ? buildAnswer({ serverStats: data.stats, rows: data.rows, condition, tagPrice: hasTag ? tagNum : null, settings }) : null),
    [data, condition, hasTag, tagNum, settings],
  );
  const verdict = view?.verdict ?? null;

  // Save the tag and the call to history once the shopper stops typing. A failure is shown, with a retry.
  const save = useCallback(async () => {
    if (!verdict || !hasTag) return;
    try {
      await api.saveCall(scanId, tagNum, verdict.call);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [verdict, hasTag, tagNum, scanId]);
  useEffect(() => {
    if (!verdict || !hasTag) return;
    const t = setTimeout(() => void save(), 800);
    return () => clearTimeout(t);
  }, [verdict, hasTag, save]);

  const pad = { paddingHorizontal: layout.screenPad };

  if (error) {
    return (
      <View style={[pad, { paddingTop: space.lg, gap: layout.cardGap }]}>
        <ErrorCard message={error} />
        <Button label="Try again" onPress={() => void load()} />
      </View>
    );
  }
  if (!data || !view) {
    return (
      <View style={[pad, { paddingTop: space.lg }]}>
        <Card style={{ padding: space.xxl, alignItems: "center" }}>
          <ActivityIndicator color={colors.accent} size="large" />
          <Text style={[type.body, { marginTop: space.lg }]}>Looking up prices...</Text>
        </Card>
      </View>
    );
  }

  const { stats, thin, empty } = view;
  const rows = view.shownRows;
  const expanded = showList ?? data.rows.length <= 5;
  const callKey: Call | null = verdict ? verdict.call : thin ? "not_enough_sales" : null;
  const vt = callKey ? verdictTheme[callKey] : null;
  const showFigures = !!verdict && verdict.call !== "not_enough_sales";

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[pad, { paddingTop: space.lg, paddingBottom: layout.sectionGap * 2, gap: layout.cardGap }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={type.itemName} numberOfLines={2}>
        {data.words}
      </Text>

      {data.charged === false ? (
        <Card>
          <Text style={type.bodyStrong}>No scan was used</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>This answer was too thin to count, so your scan was given back.</Text>
        </Card>
      ) : null}

      {empty ? (
        <Card style={{ padding: space.lg }}>
          <Text style={type.bodyStrong}>No sold listings found</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            Nothing matching these words sold in the last {data.lookbackDays} days. Add the brand and model number, or check the spelling. Your scan was not used.
          </Text>
          <Button label="Change the words" kind="quiet" onPress={() => router.back()} style={{ marginTop: space.md }} />
        </Card>
      ) : thin ? (
        <Card style={{ padding: space.lg }}>
          <Text style={type.bodyStrong}>Not enough sales to give a price</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            Only {stats.count} {stats.count === 1 ? "sale" : "sales"} matched in the last {data.lookbackDays} days. A middle price from so few would mislead you, so none is shown. The sales are listed below. Your scan was not used.
          </Text>
        </Card>
      ) : (
        <Card style={{ padding: space.lg }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.lg }}>
            <View>
              <Text style={type.cardLabel}>Median sold</Text>
              <Text style={type.medianFigure}>{money(stats.median)}</Text>
            </View>
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={[type.bodyStrong, { textAlign: "right" }]}>
                {money(stats.low)} to {money(stats.high)}
              </Text>
              <Text style={[type.small, { textAlign: "right" }]}>
                {stats.count} {stats.count === 1 ? "sale" : "sales"} in the last {data.lookbackDays} days. Most recent sale {niceDate(stats.mostRecentSale)}.
              </Text>
            </View>
          </View>
        </Card>
      )}
      {data.note ? <Text style={type.small}>{data.note}</Text> : null}
      {data.possiblyMore ? <Text style={type.small}>The data service returns at most {240} sales for one search, so this is the newest {240}, not every sale.</Text> : null}
      {fetchedText(data.fetchedAt) ? <Text style={type.small}>{fetchedText(data.fetchedAt)}</Text> : null}

      {!thin && data.stats.wideSpread ? (
        <Card>
          <Text style={type.bodyStrong}>Prices vary a lot. What shape is it in?</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>Condition usually explains a wide range. Narrow the sales to match your item. {view.unknownCount > 0 ? `${view.unknownCount} sales do not say their condition and are left out of New and Used.` : ""}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md }}>
            <ChoiceChip label="Any" selected={condition === "any"} onPress={() => setCondition("any")} />
            <ChoiceChip label="New or sealed" selected={condition === "new"} onPress={() => setCondition("new")} />
            <ChoiceChip label="Used" selected={condition === "used"} onPress={() => setCondition("used")} />
          </View>
        </Card>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Card>
          <Text style={type.cardLabel}>Price on the tag</Text>
          <View style={{ marginTop: space.sm }}>
            <FieldBox
              inputRef={tagRef}
              value={tag}
              onChangeText={setTag}
              keyboardType="decimal-pad"
              placeholder="0.00"
              prefix="$"
              prefixStyle={type.dollarSign}
              inputStyle={type.tagInput}
              height={layout.tagFieldHeight}
              filled={tag.trim() !== ""}
              accessibilityLabel="Price on the tag"
            />
          </View>
        </Card>

        {saveFailed ? (
          <Card>
            <Text style={type.bodyStrong}>Could not save this to your history</Text>
            <Button label="Try saving again" kind="quiet" onPress={() => void save()} style={{ marginTop: space.sm }} />
          </Card>
        ) : null}

        {vt && callKey ? (
          <View style={[{ backgroundColor: vt.fill, borderRadius: radius.card, padding: layout.cardPad }, shadow.verdict]}>
            <Text style={[type.verdictWord, { color: vt.text }]}>{vt.label}</Text>
            <Text style={[type.body, { color: vt.text, marginTop: 6 }]}>
              {verdict
                ? verdict.explanation
                : `Only ${stats.count} ${stats.count === 1 ? "sale" : "sales"} found. Too few to call it.`}
            </Text>
            {showFigures && verdict ? (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.lg, marginTop: space.lg }}>
                  <View style={{ flexGrow: 1, flexBasis: 120 }}>
                    <Text style={[type.cardLabel, { color: vt.soft }]}>You would keep</Text>
                    <Text style={[type.verdictFigure, { color: vt.text }]}>{money(verdict.expectedKeep)}</Text>
                  </View>
                  <View style={{ flexGrow: 1, flexBasis: 120 }}>
                    <Text style={[type.cardLabel, { color: vt.soft }]}>Estimated profit</Text>
                    <Text style={[type.verdictFigure, { color: vt.text }]}>{money(verdict.expectedProfit)}</Text>
                  </View>
                </View>
                <View style={{ height: 1, backgroundColor: vt.divider, marginTop: space.lg }} />
                <View style={{ marginTop: space.sm }}>
                  <LedgerRow tone={verdict.call} label="Median sold" value={money(verdict.medianSold)} />
                  {(verdict.buyerShipping ?? 0) > 0 ? <LedgerRow tone={verdict.call} label="Shipping the buyer pays (your setting)" value={`+${money(verdict.buyerShipping)}`} /> : null}
                  <LedgerRow tone={verdict.call} label={`Selling fee, ${settings.feePercent}% of ${money(verdict.feeBase)} (your setting)`} value={`-${money(verdict.feeAmount)}`} />
                  <LedgerRow tone={verdict.call} label="Per order fee (estimate)" value={`-${money(verdict.fixedFee)}`} />
                  <LedgerRow tone={verdict.call} label="Your shipping cost (your setting)" value={`-${money(verdict.shipping)}`} />
                  {(verdict.otherCosts ?? 0) > 0 ? <LedgerRow tone={verdict.call} label="Other costs (your setting)" value={`-${money(verdict.otherCosts)}`} /> : null}
                  <LedgerRow tone={verdict.call} bold label="You would keep" value={money(verdict.expectedKeep)} />
                  <LedgerRow tone={verdict.call} label="Tag price" value={`-${money(verdict.tagPrice)}`} />
                  <LedgerRow
                    tone={verdict.call}
                    bold
                    label="Estimated profit"
                    value={money(verdict.expectedProfit)}
                    last={verdict.returnPercent === null}
                  />
                  {verdict.returnPercent !== null ? (
                    <LedgerRow tone={verdict.call} last label="Return on cost" value={`${Math.round(verdict.returnPercent)}%`} />
                  ) : null}
                </View>
              </>
            ) : null}
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Type the tag price"
            onPress={() => tagRef.current?.focus()}
            style={{
              backgroundColor: colors.field,
              borderRadius: radius.card,
              padding: layout.cardPad,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              alignItems: "center",
            }}
          >
            <Text style={[type.bodyStrong, { textAlign: "center" }]}>Type the tag price to get the call</Text>
            <Text style={[type.small, { textAlign: "center", marginTop: space.xs }]}>The call subtracts fees and the costs in your settings. It is an estimate, not a promise.</Text>
          </Pressable>
        )}
      </View>

      <View style={{ marginTop: layout.sectionGap - layout.cardGap }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: space.sm }}>
          <Text style={[type.cardLabel, { flex: 1 }]}>The sales behind this number ({rows.length})</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowList(!expanded)}
            style={{ minHeight: layout.minTouch, justifyContent: "center", paddingLeft: space.lg }}
          >
            <Text style={[type.bodyStrong, { color: colors.accent }]}>{expanded ? "Hide" : "Show"}</Text>
          </Pressable>
        </View>
        {expanded ? (
          <Card style={{ paddingVertical: space.xs }}>
            {rows.map((r, i) => (
              <Pressable
                key={`${r.url ?? r.title}-${i}`}
                accessibilityRole={safeLink(r.url) ? "link" : "text"}
                disabled={!safeLink(r.url)}
                onPress={() => {
                  const u = safeLink(r.url);
                  if (u) void Linking.openURL(u).catch(() => {});
                }}
                style={[
                  { paddingVertical: layout.rowPad },
                  i < rows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
                ]}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.lg }}>
                  <Text style={[type.body, { flex: 1 }]} numberOfLines={2}>
                    {r.title}
                  </Text>
                  <Text style={[type.bodyStrong, { width: 88, textAlign: "right" }]}>{money(r.price)}</Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs }}>
                  <Text style={type.small}>Sold {niceDate(r.soldDate)}</Text>
                  {r.condition ? (
                    <View style={{ backgroundColor: colors.field, borderRadius: radius.pill, paddingVertical: 2, paddingHorizontal: space.sm }}>
                      <Text style={type.conditionChip}>{r.condition}</Text>
                    </View>
                  ) : (
                    <Text style={type.small}>Condition not stated</Text>
                  )}
                  {safeLink(r.url) ? <Text style={[type.small, { color: colors.accent }]}>Open listing</Text> : null}
                </View>
              </Pressable>
            ))}
          </Card>
        ) : null}
      </View>

      <Text style={[type.caption, { marginTop: space.xs }]}>{NOT_AN_APPRAISAL}</Text>
    </ScrollView>
  );
}
