package com.minipuzzle.app.core

/** Pure bookkeeping for syncing clear counts with the server (kept free of Android types for unit tests). */
object RecordMerge {
    class Result(val wins: Map<String, Int>, val pending: Map<String, Int>)

    /**
     * [pendingNow]: unsent deltas as they are now (they may have grown while the request was in flight).
     * [sent]: the deltas that the server has just added. [serverTotals]: the account's totals after adding them.
     * Clears made during the request stay pending and are shown on top of the server totals;
     * keys the account doesn't have are dropped unless something is still pending for them.
     */
    fun merge(pendingNow: Map<String, Int>, sent: Map<String, Int>, serverTotals: Map<String, Int>): Result {
        val pending = pendingNow.mapValues { (k, v) -> maxOf(0, v - (sent[k] ?: 0)) }.filterValues { it > 0 }
        val wins = (serverTotals.keys + pending.keys).associateWith { k -> (serverTotals[k] ?: 0) + (pending[k] ?: 0) }
            .filterValues { it > 0 }
        return Result(wins, pending)
    }
}
