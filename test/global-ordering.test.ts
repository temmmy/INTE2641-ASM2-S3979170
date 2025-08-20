/**
 * Tests for Global Ordering (Requirement 6)
 * Comprehensive testing of transaction ordering and fork resolution mechanisms
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { Blockchain } from '../src/domain/Blockchain';
import { GlobalOrdering, createGlobalOrderingDemo, simulateForkScenario } from '../src/domain/GlobalOrdering';
import { createTransaction, createCoinbaseTransaction, createBlock } from '../src/domain/Block';
import { Transaction } from '../src/domain/Types';

describe('Global Ordering Tests', () => {
  let blockchain: Blockchain;
  let globalOrdering: GlobalOrdering;
  
  beforeEach(() => {
    blockchain = new Blockchain();
    globalOrdering = new GlobalOrdering(blockchain);
  });

  describe('Transaction Priority Ordering', () => {
    it('should order transactions by priority correctly', () => {
      // Create transactions with different characteristics
      const lowFeeTx = createTransaction([], [{ address: 'alice', amount: 100 }]);
      const highFeeTx = createTransaction([], [{ address: 'bob', amount: 50 }]);
      
      // Add with different fees (higher fees = higher priority)
      const lowFeeResult = globalOrdering.addTransactionToOrderedPool(lowFeeTx, 10);
      const highFeeResult = globalOrdering.addTransactionToOrderedPool(highFeeTx, 50);
      
      expect(lowFeeResult.success).toBe(true);
      expect(highFeeResult.success).toBe(true);
      
      // High fee transaction should have higher priority
      const orderedTxs = globalOrdering.getOrderedPendingTransactions();
      expect(orderedTxs).toHaveLength(2);
      expect(orderedTxs[0].transaction.id).toBe(highFeeTx.id); // Higher fee first
      expect(orderedTxs[1].transaction.id).toBe(lowFeeTx.id);
      expect(orderedTxs[0].priority).toBeGreaterThan(orderedTxs[1].priority);
    });

    it('should prioritize older transactions when fees are equal', () => {
      // Create older transaction
      const olderTx = createTransaction([], [{ address: 'alice', amount: 100 }]);
      olderTx.timestamp = Date.now() - 10000; // 10 seconds ago
      
      // Create newer transaction  
      const newerTx = createTransaction([], [{ address: 'bob', amount: 100 }]);
      newerTx.timestamp = Date.now() - 1000; // 1 second ago
      
      // Add with same fees
      globalOrdering.addTransactionToOrderedPool(newerTx, 25);
      globalOrdering.addTransactionToOrderedPool(olderTx, 25);
      
      const orderedTxs = globalOrdering.getOrderedPendingTransactions();
      expect(orderedTxs[0].transaction.id).toBe(olderTx.id); // Older transaction first
      expect(orderedTxs[1].transaction.id).toBe(newerTx.id);
    });

    it('should consider transaction size in priority calculation', () => {
      // Create small transaction (fewer inputs/outputs)
      const smallTx = createTransaction([], [{ address: 'alice', amount: 100 }]);
      
      // Create large transaction (more inputs/outputs)
      const largeTx = createTransaction(
        [{ txId: 'dummy1', index: 0 }, { txId: 'dummy2', index: 0 }],
        [
          { address: 'bob', amount: 50 },
          { address: 'charlie', amount: 30 },
          { address: 'dave', amount: 20 }
        ]
      );
      
      // Add with same fees
      globalOrdering.addTransactionToOrderedPool(largeTx, 30);
      globalOrdering.addTransactionToOrderedPool(smallTx, 30);
      
      const orderedTxs = globalOrdering.getOrderedPendingTransactions();
      // Smaller transaction should have slightly higher priority
      expect(orderedTxs[0].transaction.id).toBe(smallTx.id);
      expect(orderedTxs[1].transaction.id).toBe(largeTx.id);
    });

    it('should provide correct position in ordered queue', () => {
      // Add transactions with different priorities
      const tx1 = createTransaction([], [{ address: 'user1', amount: 100 }]);
      const tx2 = createTransaction([], [{ address: 'user2', amount: 100 }]);
      const tx3 = createTransaction([], [{ address: 'user3', amount: 100 }]);
      
      const result1 = globalOrdering.addTransactionToOrderedPool(tx1, 20);
      const result2 = globalOrdering.addTransactionToOrderedPool(tx2, 50); // Highest fee
      const result3 = globalOrdering.addTransactionToOrderedPool(tx3, 30);
      
      expect(result1.position).toBe(1); // First added, position 1
      expect(result2.position).toBe(1); // Highest priority, moves to position 1
      expect(result3.position).toBe(2); // Middle priority, position 2
      
      // Verify final order: tx2 (50 fee), tx3 (30 fee), tx1 (20 fee)
      const orderedTxs = globalOrdering.getOrderedPendingTransactions();
      expect(orderedTxs[0].transaction.id).toBe(tx2.id);
      expect(orderedTxs[1].transaction.id).toBe(tx3.id);
      expect(orderedTxs[2].transaction.id).toBe(tx1.id);
    });
  });

  describe('Pending Pool Management', () => {
    it('should remove transactions from pool when included in blocks', () => {
      const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
      const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
      
      globalOrdering.addTransactionToOrderedPool(tx1, 10);
      globalOrdering.addTransactionToOrderedPool(tx2, 20);
      
      expect(globalOrdering.getPendingPoolState().totalTransactions).toBe(2);
      
      // Remove one transaction (simulate block inclusion)
      globalOrdering.removeTransactionsFromPool([tx1.id]);
      
      expect(globalOrdering.getPendingPoolState().totalTransactions).toBe(1);
      const remaining = globalOrdering.getOrderedPendingTransactions();
      expect(remaining[0].transaction.id).toBe(tx2.id);
    });

    it('should provide detailed pending pool statistics', () => {
      const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
      const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
      
      // Add transactions with different fees
      globalOrdering.addTransactionToOrderedPool(tx1, 15);
      globalOrdering.addTransactionToOrderedPool(tx2, 25);
      
      const poolState = globalOrdering.getPendingPoolState();
      expect(poolState.totalTransactions).toBe(2);
      expect(poolState.totalFees).toBe(40);
      expect(poolState.averageWaitTime).toBeGreaterThanOrEqual(0);
      expect(poolState.orderedTransactions).toHaveLength(2);
      
      // Higher fee transaction should be first
      expect(poolState.orderedTransactions[0].fees).toBe(25);
      expect(poolState.orderedTransactions[1].fees).toBe(15);
    });
  });

  describe('Block Addition and Main Chain Extension', () => {
    it('should add valid blocks to main chain successfully', () => {
      const latest = blockchain.getLatestBlock();
      const tx = createCoinbaseTransaction('miner', 50);
      
      const newBlock = createBlock(
        latest.header.index + 1,
        latest.hash,
        [tx],
        1,
        0,
        latest.header.timestamp + 1000
      );
      
      const result = globalOrdering.addBlockWithOrdering(newBlock);
      expect(result.success).toBe(true);
      expect(result.resolution).toBeUndefined(); // No fork resolution needed
      expect(blockchain.getLength()).toBe(2);
      
      const stats = globalOrdering.getOrderingStatistics();
      expect(stats.recentEvents).toHaveLength(1);
      expect(stats.recentEvents[0].type).toBe('BLOCK_ADDED');
      expect(stats.recentEvents[0].blockHeight).toBe(1);
    });

    it('should remove included transactions from pending pool', () => {
      // Add transaction to pending pool
      const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
      globalOrdering.addTransactionToOrderedPool(tx, 20);
      expect(globalOrdering.getPendingPoolState().totalTransactions).toBe(1);
      
      // Create block with the transaction
      const latest = blockchain.getLatestBlock();
      const newBlock = createBlock(
        latest.header.index + 1,
        latest.hash,
        [tx],
        1,
        0,
        latest.header.timestamp + 1000
      );
      
      const result = globalOrdering.addBlockWithOrdering(newBlock);
      expect(result.success).toBe(true);
      
      // Transaction should be removed from pending pool
      expect(globalOrdering.getPendingPoolState().totalTransactions).toBe(0);
    });

    it('should reject invalid blocks', () => {
      const latest = blockchain.getLatestBlock();
      const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
      
      // Create block with invalid previous hash
      const invalidBlock = createBlock(
        latest.header.index + 1,
        'invalid_prev_hash',
        [tx],
        1,
        0,
        latest.header.timestamp + 1000
      );
      
      const result = globalOrdering.addBlockWithOrdering(invalidBlock);
      expect(result.success).toBe(false);
      expect(result.error).toContain('Block references unknown parent hash');
      expect(blockchain.getLength()).toBe(1); // Should not be added
    });
  });

  describe('Fork Detection and Resolution', () => {
    it('should detect forks when blocks reference same parent', () => {
      const latest = blockchain.getLatestBlock();
      
      // Create first competing block
      const tx1 = createCoinbaseTransaction('miner1', 50);
      const block1 = createBlock(
        latest.header.index + 1,
        latest.hash,
        [tx1],
        2, // Higher difficulty
        0,
        latest.header.timestamp + 1000
      );
      
      // Add first block successfully
      const result1 = globalOrdering.addBlockWithOrdering(block1);
      expect(result1.success).toBe(true);
      expect(blockchain.getLength()).toBe(2);
      
      // Create second competing block (same parent, creates fork)
      const tx2 = createCoinbaseTransaction('miner2', 50);
      const block2 = createBlock(
        latest.header.index + 1,
        latest.hash, // Same parent as block1
        [tx2],
        1, // Lower difficulty
        0,
        latest.header.timestamp + 2000
      );
      
      // This should trigger fork detection
      const result2 = globalOrdering.addBlockWithOrdering(block2);
      expect(result2.success).toBe(true);
      expect(result2.resolution).toBeDefined();
      expect(result2.resolution!.conflictType).toBe('STALE_BLOCK');
      
      // Current chain should win (higher difficulty)
      expect(blockchain.getLength()).toBe(2);
      expect(blockchain.getLatestBlock().hash).toBe(block1.hash);
      
      // Block2 should be orphaned
      expect(result2.resolution!.orphanedBlocks).toHaveLength(1);
      expect(result2.resolution!.orphanedBlocks[0].hash).toBe(block2.hash);
      
      const stats = globalOrdering.getOrderingStatistics();
      expect(stats.orphanBlocks).toBe(1);
      expect(stats.recentEvents.some(e => e.type === 'FORK_DETECTED')).toBe(true);
    });

    it('should perform chain reorganization when alternative chain has more work', () => {
      // Build initial chain with low difficulty
      const tx1 = createCoinbaseTransaction('miner1', 50);
      const block1 = createBlock(1, blockchain.getLatestBlock().hash, [tx1], 1); // Difficulty 1
      blockchain.addBlock(block1);
      
      const tx2 = createCoinbaseTransaction('miner1', 50);
      const block2 = createBlock(2, block1.hash, [tx2], 1); // Difficulty 1
      blockchain.addBlock(block2);
      
      expect(blockchain.getLength()).toBe(3); // Genesis + 2 blocks
      
      // Create alternative fork with higher total work
      const altTx1 = createCoinbaseTransaction('miner2', 50);
      const altBlock1 = createBlock(
        1,
        blockchain.getBlock(0)!.hash, // Fork from genesis
        [altTx1],
        3 // Higher difficulty
      );
      
      // Create GlobalOrdering instance with current blockchain state
      const globalOrdering = new GlobalOrdering(blockchain);
      
      // Add alternative block (this should trigger reorganization)
      const result = globalOrdering.addBlockWithOrdering(altBlock1);
      expect(result.success).toBe(true);
      expect(result.resolution).toBeDefined();
      expect(result.resolution!.conflictType).toBe('REORG');
      
      // Chain should be reorganized to the higher-work alternative
      expect(blockchain.getLength()).toBe(2); // Genesis + altBlock1
      expect(blockchain.getBlock(1)!.hash).toBe(altBlock1.hash);
      
      // Original blocks should be orphaned (the two blocks that were replaced)
      expect(result.resolution!.orphanedBlocks).toHaveLength(2);
      
      const stats = globalOrdering.getOrderingStatistics();
      expect(stats.recentEvents.some(e => e.type === 'REORG_COMPLETED')).toBe(true);
    });

    it('should resolve ties using timestamp and hash comparison', () => {
      const latest = blockchain.getLatestBlock();
      
      // Create first block
      const tx1 = createCoinbaseTransaction('miner1', 50);
      const block1 = createBlock(
        latest.header.index + 1,
        latest.hash,
        [tx1],
        5, // Same difficulty
        0,
        1000 // Earlier timestamp
      );
      
      globalOrdering.addBlockWithOrdering(block1);
      
      // Create competing block with same total work
      const tx2 = createCoinbaseTransaction('miner2', 50);
      const block2 = createBlock(
        latest.header.index + 1,
        latest.hash,
        [tx2],
        5, // Same difficulty
        0,
        2000 // Later timestamp
      );
      
      const result = globalOrdering.addBlockWithOrdering(block2);
      expect(result.success).toBe(true);
      expect(result.resolution).toBeDefined();
      expect(result.resolution!.conflictType).toBe('STALE_BLOCK');
      expect(result.resolution!.resolutionReason).toContain('earlier timestamp');
      
      // Block1 should win (earlier timestamp)
      expect(blockchain.getLatestBlock().hash).toBe(block1.hash);
      expect(result.resolution!.orphanedBlocks[0].hash).toBe(block2.hash);
    });
  });

  describe('Orphan Block Management', () => {
    it('should track orphan blocks correctly', () => {
      const latest = blockchain.getLatestBlock();
      
      // Create main chain block
      const mainTx = createCoinbaseTransaction('main_miner', 50);
      const mainBlock = createBlock(
        latest.header.index + 1,
        latest.hash,
        [mainTx],
        3
      );
      
      globalOrdering.addBlockWithOrdering(mainBlock);
      
      // Create orphan block (lower work)
      const orphanTx = createCoinbaseTransaction('orphan_miner', 50);
      const orphanBlock = createBlock(
        latest.header.index + 1,
        latest.hash,
        [orphanTx],
        1 // Lower difficulty
      );
      
      globalOrdering.addBlockWithOrdering(orphanBlock);
      
      // Check orphan tracking
      const orphans = globalOrdering.getOrphanBlocks();
      expect(orphans).toHaveLength(1);
      expect(orphans[0].hash).toBe(orphanBlock.hash);
      
      const stats = globalOrdering.getOrderingStatistics();
      expect(stats.orphanBlocks).toBe(1);
      
      // Test orphan cleanup
      globalOrdering.clearOrphanBlocks();
      expect(globalOrdering.getOrphanBlocks()).toHaveLength(0);
      expect(globalOrdering.getOrderingStatistics().orphanBlocks).toBe(0);
    });
  });

  describe('Ordering Consistency Validation', () => {
    it('should validate ordering consistency correctly', () => {
      // Create valid chain
      const tx1 = createCoinbaseTransaction('miner', 50);
      const block1 = createBlock(1, blockchain.getLatestBlock().hash, [tx1], 1);
      blockchain.addBlock(block1);
      
      const validation = globalOrdering.validateOrderingConsistency();
      expect(validation.isConsistent).toBe(true);
      expect(validation.issues).toHaveLength(0);
      expect(validation.recommendations).toHaveLength(0);
    });

    it('should detect chain inconsistencies', () => {
      // Create chain and then tamper with it
      const tx1 = createCoinbaseTransaction('miner', 50);
      const block1 = createBlock(1, blockchain.getLatestBlock().hash, [tx1], 1);
      blockchain.addBlock(block1);
      
      // Tamper with the chain - set timestamp before genesis
      const genesisTimestamp = blockchain.getBlock(0)!.header.timestamp;
      blockchain.tamperWithBlock(1, 'header.timestamp', genesisTimestamp - 1000); // Invalid timestamp
      
      const validation = globalOrdering.validateOrderingConsistency();
      expect(validation.isConsistent).toBe(false);
      expect(validation.issues.length).toBeGreaterThan(0);
      expect(validation.issues.some(issue => 
        issue.includes('Timestamp ordering violation')
      )).toBe(true);
    });

    it('should provide recommendations for large pending pools', () => {
      // Add many transactions to create large pending pool
      for (let i = 0; i < 1100; i++) {
        const tx = createTransaction([], [{ address: `user${i}`, amount: 100 }]);
        globalOrdering.addTransactionToOrderedPool(tx, 10);
      }
      
      const validation = globalOrdering.validateOrderingConsistency();
      expect(validation.recommendations.some(rec => 
        rec.includes('Large pending pool detected')
      )).toBe(true);
    });
  });

  describe('Conflict Resolution History', () => {
    it('should maintain conflict resolution history', () => {
      const latest = blockchain.getLatestBlock();
      
      // Create competing blocks to generate conflicts
      const tx1 = createCoinbaseTransaction('miner1', 50);
      const block1 = createBlock(latest.header.index + 1, latest.hash, [tx1], 2);
      
      const tx2 = createCoinbaseTransaction('miner2', 50);
      const block2 = createBlock(latest.header.index + 1, latest.hash, [tx2], 1);
      
      globalOrdering.addBlockWithOrdering(block1);
      globalOrdering.addBlockWithOrdering(block2);
      
      const history = globalOrdering.getConflictResolutionHistory();
      expect(history).toHaveLength(1);
      expect(history[0].conflictType).toBe('STALE_BLOCK');
      expect(history[0].orphanedBlocks).toHaveLength(1);
      expect(history[0].resolutionReason).toContain('more work');
    });
  });

  describe('Ordering Statistics and Monitoring', () => {
    it('should provide comprehensive ordering statistics', () => {
      // Add some transactions
      const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
      const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
      
      globalOrdering.addTransactionToOrderedPool(tx1, 15);
      globalOrdering.addTransactionToOrderedPool(tx2, 25);
      
      // Add a block to create some events
      const latest = blockchain.getLatestBlock();
      const blockTx = createCoinbaseTransaction('miner', 50);
      const newBlock = createBlock(latest.header.index + 1, latest.hash, [blockTx], 1);
      globalOrdering.addBlockWithOrdering(newBlock);
      
      const stats = globalOrdering.getOrderingStatistics();
      expect(stats.pendingTransactions).toBe(2);
      expect(stats.orphanBlocks).toBe(0);
      expect(stats.totalConflictResolutions).toBe(0);
      expect(stats.averageTransactionPriority).toBeGreaterThan(0);
      expect(stats.recentEvents.length).toBeGreaterThan(0);
      expect(stats.recentEvents.some(e => e.type === 'BLOCK_ADDED')).toBe(true);
    });
  });

  describe('Global Ordering Demo', () => {
    it('should provide educational demonstration', () => {
      const demo = createGlobalOrderingDemo();
      
      expect(demo.title).toContain('Global Ordering');
      expect(demo.steps).toHaveLength(10);
      expect(demo.steps[0]).toContain('Network receives multiple transactions');
      expect(demo.steps[5]).toContain('Two miners find blocks simultaneously');
      expect(demo.steps[9]).toContain('Network maintains consistent global ordering');
      expect(demo.outcome).toContain('All nodes agree on transaction and block ordering');
    });
  });

  describe('Fork Simulation', () => {
    it('should simulate fork scenarios correctly', () => {
      const latest = blockchain.getLatestBlock();
      
      const tx1 = createCoinbaseTransaction('miner1', 50);
      const forkBlock1 = createBlock(latest.header.index + 1, latest.hash, [tx1], 2);
      
      const tx2 = createCoinbaseTransaction('miner2', 50);
      const forkBlock2 = createBlock(latest.header.index + 1, latest.hash, [tx2], 1);
      
      const resolution = simulateForkScenario(blockchain, forkBlock1, forkBlock2);
      
      expect(resolution.conflictType).toBe('STALE_BLOCK');
      expect(resolution.canonicalChain.length).toBeGreaterThan(1);
      expect(resolution.orphanedBlocks).toHaveLength(1);
      expect(resolution.resolutionReason).toContain('more work');
    });
  });

  describe('Transaction Pool Integration', () => {
    it('should reprocess orphaned transactions after reorganization', () => {
      // Build initial chain with a non-coinbase transaction
      const tx1 = createTransaction(
        [{ txId: 'dummy_input', index: 0 }], // Has inputs, so not a coinbase
        [{ address: 'alice', amount: 100 }]
      );
      const block1 = createBlock(1, blockchain.getLatestBlock().hash, [tx1], 1);
      blockchain.addBlock(block1);
      
      // Create alternative chain with higher work but different transactions
      const altTx1 = createTransaction([], [{ address: 'charlie', amount: 150 }]);
      const altBlock1 = createBlock(1, blockchain.getBlock(0)!.hash, [altTx1], 5); // Much higher difficulty
      
      const globalOrdering = new GlobalOrdering(blockchain);
      
      // This should cause reorganization and reprocess original transactions
      const result = globalOrdering.addBlockWithOrdering(altBlock1);
      expect(result.success).toBe(true);
      expect(result.resolution!.conflictType).toBe('REORG');
      
      // Original transaction should be back in pending pool
      const pendingState = globalOrdering.getPendingPoolState();
      expect(pendingState.totalTransactions).toBe(1); // tx1 should be re-added
      
      const pendingTxs = pendingState.orderedTransactions;
      const pendingIds = pendingTxs.map(p => p.transaction.id);
      expect(pendingIds).toContain(tx1.id);
    });
  });
});