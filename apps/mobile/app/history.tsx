import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, FlatList, Pressable, Text, View } from "react-native";
import { api, type ScanSummary } from "../src/api";
import { callPill, colors, layout, radius, space, type, type Call } from "../src/theme";
import { Button, Card, ErrorCard, Pill, StripeCard, money, niceDate } from "../src/ui";

export default function History() {
  const router = useRouter();
  const [scans, setScans] = useState<ScanSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [missing, setMissing] = useState(0);

  const generation = useRef(0);
  const loading = useRef(false);
  useFocusEffect(
    useCallback(() => {
      const id = ++generation.current;
      loading.current = true;
      setScans(null);
      setNext(null);
      setMissing(0);
      setMore(false);
      setError(null);
      api
        .history()
        .then((r) => {
          if (id !== generation.current) return;
          setScans(r.scans);
          setNext(r.nextCursor);
          setMissing(r.missingScans);
        })
        .catch((e: Error) => { if (id === generation.current) setError(e.message); })
        .finally(() => { if (id === generation.current) loading.current = false; });
      return () => { generation.current++; };
    }, []),
  );

  const loadMore = () => {
    if (!next || loading.current) return;
    const id = generation.current;
    loading.current = true;
    setError(null);
    setMore(true);
    api
      .history(next)
      .then((r) => {
        if (id !== generation.current) return;
        setScans((cur) => [...(cur ?? []), ...r.scans]);
        setNext(r.nextCursor);
        setMissing((cur) => cur + r.missingScans);
      })
      .catch((e: Error) => { if (id === generation.current) setError(e.message); })
      .finally(() => {
        if (id !== generation.current) return;
        loading.current = false;
        setMore(false);
      });
  };

  const confirmDelete = (s: ScanSummary) =>
    Alert.alert("Delete this scan?", s.name, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void api
            .remove(s.id)
            .then(() => setScans((cur) => (cur ?? []).filter((x) => x.id !== s.id)))
            .catch((e: Error) => setError(`Could not delete that scan. ${e.message}`));
        },
      },
    ]);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={scans ?? []}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: layout.screenPad, paddingBottom: layout.sectionGap * 2 }}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        ListHeaderComponent={error || missing ? (
          <View style={{ marginBottom: space.md, gap: space.md }}>
            {error ? <ErrorCard message={error} /> : null}
            {missing ? <Card><Text style={type.small}>{missing} saved scan {missing === 1 ? "record" : "records"} could not be read and {missing === 1 ? "is" : "are"} not shown here.</Text></Card> : null}
          </View>
        ) : undefined}
        ListEmptyComponent={
          scans && !missing && !error && !next ? (
            <Card style={{ padding: space.xxl, alignItems: "center" }}>
              <View style={{ width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" }}>
                <Text style={type.emptyBadge}>No scans</Text>
              </View>
              <Text style={[type.body, { textAlign: "center", marginTop: space.lg }]}>
                No saved scans yet.
              </Text>

            </Card>
          ) : undefined
        }
        renderItem={({ item }) => {
          const key = item.call as Call | null;
          const pill = key ? callPill[key] : undefined;
          const priced = item.count !== null;
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                priced
                  ? router.push({ pathname: "/answer", params: { scanId: item.id, saved: "1" } })
                  : router.push({ pathname: "/confirm", params: { scanId: item.id, solid: "1" } })
              }
              onLongPress={() => confirmDelete(item)}
            >
              <StripeCard stripe={pill ? pill.stripe : colors.lineSoft} padding={space.lg}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md }}>
                  <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={2}>
                    {item.name}
                  </Text>
                  {pill ? <Pill label={pill.label} ground={pill.ground} textColor={pill.text} /> : null}
                </View>
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.sm, marginTop: 6 }}>
                  <Text style={[type.small, { flex: 1 }]}>
                    {niceDate(item.createdAt)}
                    {priced && item.median !== null ? (
                      <>
                        {" · median "}
                        <Text style={type.smallStrong}>{money(item.median)}</Text>
                        {` · ${item.count} sales`}
                      </>
                    ) : priced ? (
                      ` · ${item.count} ${item.count === 1 ? "sale" : "sales"}, too few for a price`
                    ) : (
                      " · not priced yet"
                    )}
                    {item.tagPrice !== null ? (
                      <>
                        {" · tag "}
                        <Text style={type.smallStrong}>{money(item.tagPrice)}</Text>
                      </>
                    ) : null}
                  </Text>
                </View>
              </StripeCard>
            </Pressable>
          );
        }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          next ? <Button label={more ? "Loading" : "Load more"} disabled={more} onPress={loadMore} /> : scans && scans.length > 0 ? <Text style={[type.caption, { textAlign: "center", marginTop: space.sm }]}>Press and hold a scan to delete it.</Text> : undefined
        }
      />
    </View>
  );
}
