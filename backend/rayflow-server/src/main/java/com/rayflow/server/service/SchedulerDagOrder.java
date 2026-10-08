package com.rayflow.server.service;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Shared topological ordering for scheduler definitions and execution snapshots. */
final class SchedulerDagOrder {

    private SchedulerDagOrder() {
    }

    static List<String> topologicalOrder(Collection<String> nodeKeys, Collection<Edge> edges) {
        Map<String, List<String>> outgoing = new LinkedHashMap<>();
        Map<String, Integer> indegree = new LinkedHashMap<>();
        for (String nodeKey : nodeKeys) {
            outgoing.putIfAbsent(nodeKey, new ArrayList<>());
            indegree.putIfAbsent(nodeKey, 0);
        }

        for (Edge edge : edges) {
            if (edge == null || !outgoing.containsKey(edge.from()) || !indegree.containsKey(edge.to())) {
                continue;
            }
            outgoing.get(edge.from()).add(edge.to());
            indegree.compute(edge.to(), (key, degree) -> degree + 1);
        }

        ArrayDeque<String> ready = new ArrayDeque<>();
        indegree.forEach((nodeKey, degree) -> {
            if (degree == 0) {
                ready.addLast(nodeKey);
            }
        });

        List<String> order = new ArrayList<>(indegree.size());
        while (!ready.isEmpty()) {
            String nodeKey = ready.removeFirst();
            order.add(nodeKey);
            for (String next : outgoing.get(nodeKey)) {
                int degree = indegree.compute(next, (key, current) -> current - 1);
                if (degree == 0) {
                    ready.addLast(next);
                }
            }
        }
        return order;
    }

    record Edge(String from, String to) {
    }
}
