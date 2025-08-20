/**
 * Tests for PoW Consensus Mechanism (Requirement 4)
 * Verifies mining, difficulty adjustment, and consensus validation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PoWMiner, DEFAULT_CHAIN_CONFIG, quickValidatePoW, getDifficultyStats } from '../src/domain/Mining';
import { ConsensusEngine } from '../src/domain/Consensus';
import { Blockchain } from '../src/domain/Blockchain';
import { TransactionManager } from '../src/domain/TransactionManager';
import { createTransaction, createGenesisBlock } from '../src/domain/Block';
import { verifyProofOfWork } from '../src/domain/Crypto';

describe('PoW Mining Tests', () => {
  let miner: PoWMiner;
  
  beforeEach(() => {
    miner = new PoWMiner({
      ...DEFAULT_CHAIN_CONFIG,
      targetBlockTime: 10 // Faster for testing
    });
  });

  it('should mine a block with correct PoW', async () => {
    const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
    
    const { block, result } = await miner.mineBlock(
      1,
      'previous_hash',
      [tx],
      1, // Low difficulty for fast testing
      Date.now(),
      'miner_alice'
    );
    
    // Verify block structure
    expect(block.header.index).toBe(1);
    expect(block.header.prevHash).toBe('previous_hash');
    expect(block.header.difficulty).toBe(1);
    expect(block.header.nonce).toBeGreaterThan(0);
    expect(block.transactions.length).toBe(2); // Original tx + coinbase
    
    // Verify PoW
    expect(verifyProofOfWork(block.hash, 1)).toBe(true);
    expect(block.hash.startsWith('0')).toBe(true); // Difficulty 1 = 1 leading zero
    
    // Verify mining result
    expect(result.nonce).toBe(block.header.nonce);
    expect(result.hash).toBe(block.hash);
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0); // Can be 0 in fast test environments
  }, 30000); // 30 second timeout for mining

  it('should validate PoW correctly', async () => {
    const tx = createTransaction([], [{ address: 'bob', amount: 200 }]);
    const { block } = await miner.mineBlock(1, 'prev', [tx], 1, Date.now(), 'miner');
    
    // Valid block should pass validation
    const validation = quickValidatePoW(block);
    expect(validation.valid).toBe(true);
    expect(validation.hashValid).toBe(true);
    expect(validation.difficultyMet).toBe(true);
    
    // Tampered block should fail validation
    const tamperedBlock = { ...block };
    tamperedBlock.header.nonce = 99999;
    // Don't update hash - simulate tampering
    
    const invalidValidation = quickValidatePoW(tamperedBlock);
    expect(invalidValidation.valid).toBe(false);
    expect(invalidValidation.hashValid).toBe(false);
  }, 30000);

  it('should adjust difficulty based on block times', async () => {
    // Create blockchain with controlled timestamps
    const blockchain = new Blockchain();
    
    // Mine blocks quickly (simulate fast mining)
    const fastBlocks = [];
    for (let i = 1; i <= 5; i++) {
      const latest = blockchain.getLatestBlock();
      const tx = createTransaction([], [{ address: `user${i}`, amount: i * 10 }]);
      
      const { block } = await miner.mineBlock(
        i,
        latest.hash,
        [tx],
        1,
        latest.header.timestamp + 1000, // Only 1 second between blocks (target is 10s, very fast)
        'miner'
      );
      
      blockchain.addBlock(block);
      fastBlocks.push(block);
    }
    
    // Calculate next difficulty
    const currentDifficulty = 1;
    const nextDifficulty = miner.calculateNextDifficulty(fastBlocks, currentDifficulty);
    
    // Should increase difficulty since blocks are coming too fast
    expect(nextDifficulty).toBeGreaterThan(currentDifficulty);
  }, 60000);

  it('should decrease difficulty when blocks are slow', () => {
    // Create blocks with slow timestamps
    const genesis = createGenesisBlock();
    const slowBlocks = [genesis];
    
    // Simulate very slow blocks (120 seconds each, target is 10s)
    for (let i = 1; i <= 5; i++) {
      const prevBlock = slowBlocks[i - 1];
      const tx = createTransaction([], [{ address: `user${i}`, amount: i * 10 }]);
      
      // Create block manually with slow timestamp
      const mockBlock = {
        header: {
          index: i,
          timestamp: prevBlock.header.timestamp + 120000, // 120 seconds (target is 10s, very slow)
          prevHash: prevBlock.hash,
          merkleRoot: 'mock_merkle',
          difficulty: 3, // Start with higher difficulty
          nonce: 123
        },
        transactions: [tx],
        hash: 'mock_hash'
      };
      
      slowBlocks.push(mockBlock as any);
    }
    
    const nextDifficulty = miner.calculateNextDifficulty(slowBlocks, 3);
    
    // Should decrease difficulty since blocks are coming too slow
    expect(nextDifficulty).toBeLessThan(3);
    expect(nextDifficulty).toBeGreaterThanOrEqual(1); // Never go below 1
  });

  it('should maintain difficulty stats correctly', async () => {
    const blocks = [];
    
    // Create blocks with varying difficulties
    for (let i = 0; i < 5; i++) {
      const difficulty = Math.floor(Math.random() * 3) + 1; // Random 1-3
      const { block } = await miner.mineBlock(
        i,
        i === 0 ? '0' : blocks[i-1].hash,
        [],
        difficulty,
        Date.now() + i * 1000,
        'miner'
      );
      blocks.push(block);
    }
    
    const stats = getDifficultyStats(blocks);
    
    expect(stats.minDifficulty).toBeGreaterThanOrEqual(1);
    expect(stats.maxDifficulty).toBeLessThanOrEqual(3);
    expect(stats.averageDifficulty).toBeGreaterThan(0);
    expect(stats.currentDifficulty).toBe(blocks[blocks.length - 1].header.difficulty);
    expect(['increasing', 'decreasing', 'stable']).toContain(stats.difficultyTrend);
  }, 60000);

  it('should track mining statistics', async () => {
    const initialStats = miner.getStats();
    expect(initialStats.blocksMinedSinceStart).toBe(0);
    expect(initialStats.totalHashesTried).toBe(0);
    
    const tx = createTransaction([], [{ address: 'test', amount: 50 }]);
    await miner.mineBlock(1, 'prev', [tx], 1, Date.now(), 'miner');
    
    const afterStats = miner.getStats();
    expect(afterStats.blocksMinedSinceStart).toBe(1);
    expect(afterStats.totalHashesTried).toBeGreaterThan(0);
    expect(afterStats.averageHashRate).toBeGreaterThanOrEqual(0); // Can be 0 in very fast test environments
    expect(afterStats.lastBlockTime).toBeGreaterThanOrEqual(0); // Can be 0 in very fast test environments
  }, 30000);
});

describe('Consensus Engine Tests', () => {
  let consensusEngine: ConsensusEngine;
  let blockchain: Blockchain;
  let txManager: TransactionManager;
  
  beforeEach(() => {
    blockchain = new Blockchain();
    txManager = new TransactionManager();
    consensusEngine = new ConsensusEngine(blockchain, txManager, {
      ...DEFAULT_CHAIN_CONFIG,
      targetBlockTime: 5 // Very fast for testing
    });
    
    // Initialize with genesis block
    txManager.processBlock(blockchain.getBlock(0)!);
  });

  it('should accept and validate transactions before mining', () => {
    const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
    
    const result = consensusEngine.addTransaction(tx);
    expect(result.accepted).toBe(true);
    expect(result.error).toBeUndefined();
    
    const pending = consensusEngine.getPendingTransactions();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(tx.id);
  });

  it('should reject invalid transactions', () => {
    // Create transaction with invalid output (negative amount)
    const invalidTx = createTransaction([], [{ address: 'alice', amount: -100 }]);
    
    const result = consensusEngine.addTransaction(invalidTx);
    expect(result.accepted).toBe(false);
    expect(result.error).toContain('validation failed');
    
    const pending = consensusEngine.getPendingTransactions();
    expect(pending).toHaveLength(0);
  });

  it('should mine blocks with pending transactions', async () => {
    // Add some transactions
    const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
    
    consensusEngine.addTransaction(tx1);
    consensusEngine.addTransaction(tx2);
    
    expect(consensusEngine.getPendingTransactions()).toHaveLength(2);
    
    // Mine a block
    const result = await consensusEngine.mineBlock('miner_address');
    
    expect(result.success).toBe(true);
    expect(result.block).toBeDefined();
    expect(result.error).toBeUndefined();
    
    // Check that block was added to blockchain
    const blockchain = consensusEngine.getBlockchain();
    expect(blockchain.getLength()).toBe(2); // Genesis + mined block
    
    // Check that transactions were processed
    expect(consensusEngine.getPendingTransactions()).toHaveLength(0);
    
    // Verify block contains transactions + coinbase
    const minedBlock = blockchain.getLatestBlock();
    expect(minedBlock.transactions.length).toBe(3); // 2 pending + 1 coinbase
  }, 60000);

  it('should validate consensus rules', async () => {
    // Mine a few blocks
    for (let i = 0; i < 3; i++) {
      const tx = createTransaction([], [{ address: `user${i}`, amount: (i + 1) * 100 }]);
      consensusEngine.addTransaction(tx);
      
      const result = await consensusEngine.mineBlock('miner');
      expect(result.success).toBe(true);
    }
    
    // Validate consensus
    const validation = consensusEngine.validateConsensus();
    
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(validation.chainValid).toBe(true);
    expect(validation.powValid).toBe(true);
    expect(validation.difficultyValid).toBe(true);
    expect(validation.blockStats.totalBlocks).toBe(4); // Genesis + 3 mined
    expect(validation.blockStats.validPoWBlocks).toBe(4);
  }, 120000);

  it('should provide comprehensive consensus statistics', async () => {
    // Mine a block to get some stats
    const tx = createTransaction([], [{ address: 'test', amount: 100 }]);
    consensusEngine.addTransaction(tx);
    
    await consensusEngine.mineBlock('test_miner');
    
    const stats = consensusEngine.getConsensusStats();
    
    expect(stats.blockchain.length).toBe(2);
    expect(stats.blockchain.isValid).toBe(true);
    expect(stats.blockchain.latestBlockHash).toBeDefined();
    
    expect(stats.mining.blocksMinedSinceStart).toBe(1);
    expect(stats.mining.totalHashesTried).toBeGreaterThan(0);
    
    expect(stats.difficulty.currentDifficulty).toBeGreaterThanOrEqual(1);
    expect(stats.difficulty.minDifficulty).toBeGreaterThanOrEqual(1);
    
    expect(stats.transactions.pending).toBe(0);
    expect(stats.transactions.totalProcessed).toBeGreaterThan(0);
    expect(stats.transactions.utxoSetSize).toBeGreaterThan(0);
  }, 60000);

  it('should handle mining failures gracefully', async () => {
    // Try to mine with no miner address (should still work)
    const tx = createTransaction([], [{ address: 'test', amount: 50 }]);
    consensusEngine.addTransaction(tx);
    
    // This should work even without coinbase
    const result = await consensusEngine.mineBlock('');
    expect(result.success).toBe(true);
  }, 30000);

  it('should prevent duplicate transactions in pending pool', () => {
    const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
    
    // Add transaction twice
    const result1 = consensusEngine.addTransaction(tx);
    const result2 = consensusEngine.addTransaction(tx);
    
    expect(result1.accepted).toBe(true);
    expect(result2.accepted).toBe(false);
    expect(result2.error).toContain('already in pending pool');
    
    expect(consensusEngine.getPendingTransactions()).toHaveLength(1);
  });
});