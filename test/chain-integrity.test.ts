/**
 * Tests for Chain Integrity & Hashing (Requirement 2)
 * Verifies cryptographic linking and immutability detection
 */

import { describe, it, expect } from 'vitest';
import { Blockchain } from '../src/domain/Blockchain';
import { createBlock, createTransaction } from '../src/domain/Block';
import { validateChainWithDetails, demonstrateImmutability } from '../src/domain/Validation';

describe('Chain Integrity & Hashing Tests', () => {
  it('should create a valid blockchain with genesis block', () => {
    const blockchain = new Blockchain();
    
    expect(blockchain.getLength()).toBe(1);
    expect(blockchain.isValid()).toBe(true);
    
    const genesis = blockchain.getBlock(0);
    expect(genesis).toBeDefined();
    expect(genesis!.header.index).toBe(0);
    expect(genesis!.header.prevHash).toBe('0'.repeat(64));
  });

  it('should accept valid blocks that properly link to previous blocks', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    // Create a valid transaction
    const tx = createTransaction([], [{ address: 'bob', amount: 100 }]);
    
    // Create a valid block
    const newBlock = createBlock(
      latest.header.index + 1,
      latest.hash,
      [tx],
      1,
      0,
      latest.header.timestamp + 1000
    );
    
    const result = blockchain.addBlock(newBlock);
    expect(result.errors).toHaveLength(0);
    expect(result.isValid).toBe(true);
    expect(blockchain.getLength()).toBe(2);
    expect(blockchain.isValid()).toBe(true);
  });

  it('should reject blocks with invalid previous hash', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    const tx = createTransaction([], [{ address: 'bob', amount: 100 }]);
    
    // Create block with wrong previous hash
    const invalidBlock = createBlock(
      latest.header.index + 1,
      'wrong_hash',
      [tx],
      1,
      0,
      latest.header.timestamp + 1000
    );
    
    const result = blockchain.addBlock(invalidBlock);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.isValid).toBe(false);
    expect(result.errors[0].type).toBe('INVALID_PREV_HASH');
    expect(blockchain.getLength()).toBe(1); // Block should not be added
  });

  it('should reject blocks with invalid timestamps', () => {
    const blockchain = new Blockchain();
    
    // First add a valid block with timestamp 1000
    const latest1 = blockchain.getLatestBlock();
    const tx1 = createTransaction([], [{ address: 'alice', amount: 50 }]);
    const validBlock = createBlock(latest1.header.index + 1, latest1.hash, [tx1], 1, 0, 1000);
    blockchain.addBlock(validBlock);
    
    // Now try to add a block with earlier timestamp
    const latest2 = blockchain.getLatestBlock();
    const tx2 = createTransaction([], [{ address: 'bob', amount: 100 }]);
    
    // Create block with timestamp before previous block
    const invalidBlock = createBlock(
      latest2.header.index + 1,
      latest2.hash,
      [tx2],
      1,
      0,
      500 // Invalid: before previous block timestamp (1000)
    );
    
    const result = blockchain.addBlock(invalidBlock);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.isValid).toBe(false);
    expect(result.errors.some(e => e.type === 'INVALID_TIMESTAMP')).toBe(true);
  });

  it('should detect hash tampering and maintain immutability', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    // Add a valid block
    const tx = createTransaction([], [{ address: 'alice', amount: 50 }]);
    const block = createBlock(latest.header.index + 1, latest.hash, [tx], 1, 0, latest.header.timestamp + 1000);
    blockchain.addBlock(block);
    
    expect(blockchain.isValid()).toBe(true);
    
    // Tamper with the genesis block
    const result = demonstrateImmutability(blockchain, 0, 'header.nonce', 999);
    
    expect(result.tamperingSuccess).toBe(true);
    expect(result.beforeValidation).toContain('✅');
    expect(result.afterValidation).toContain('❌');
    expect(blockchain.isValid()).toBe(false);
  });

  it('should detect Merkle root tampering', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    // Add a block with transactions
    const tx1 = createTransaction([], [{ address: 'alice', amount: 30 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 20 }]);
    const block = createBlock(latest.header.index + 1, latest.hash, [tx1, tx2], 1, 0, latest.header.timestamp + 1000);
    
    blockchain.addBlock(block);
    expect(blockchain.isValid()).toBe(true);
    
    // Tamper with Merkle root
    blockchain.tamperWithBlock(1, 'header.merkleRoot', 'fake_merkle_root');
    
    const errors = blockchain.validateChain();
    expect(errors.some(e => e.type === 'INVALID_MERKLE')).toBe(true);
    expect(blockchain.isValid()).toBe(false);
  });

  it('should validate entire chain and detect cascade failures', () => {
    const blockchain = new Blockchain();
    
    // Build a chain of 3 blocks
    for (let i = 1; i <= 3; i++) {
      const latest = blockchain.getLatestBlock();
      const tx = createTransaction([], [{ address: `user${i}`, amount: i * 10 }]);
      const block = createBlock(latest.header.index + 1, latest.hash, [tx], 1, 0, latest.header.timestamp + 1000);
      blockchain.addBlock(block);
    }
    
    expect(blockchain.getLength()).toBe(4);
    expect(blockchain.isValid()).toBe(true);
    
    // Tamper with middle block (index 1) - change the hash directly to simulate deeper tampering
    blockchain.tamperWithBlock(1, 'hash', 'fake_hash_that_breaks_chain');
    
    const validation = validateChainWithDetails(blockchain);
    expect(validation.isValid).toBe(false);
    
    // Should detect multiple errors:
    // 1. Hash mismatch in tampered block (because hash doesn't match computed hash)
    // 2. Previous hash mismatch in subsequent blocks (because they reference the old hash)
    expect(validation.errors.length).toBeGreaterThan(1);
    
    // Check that subsequent blocks are affected
    const hashErrors = validation.errors.filter(e => e.type === 'INVALID_HASH');
    const prevHashErrors = validation.errors.filter(e => e.type === 'INVALID_PREV_HASH');
    
    expect(hashErrors.length).toBeGreaterThan(0);
    expect(prevHashErrors.length).toBeGreaterThan(0);
  });

  it('should properly validate block sequence and indexing', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    const tx = createTransaction([], [{ address: 'test', amount: 100 }]);
    
    // Try to add block with wrong index
    const wrongIndexBlock = createBlock(
      99, // Wrong index (should be 1)
      latest.hash,
      [tx],
      1,
      0,
      latest.header.timestamp + 1000
    );
    
    const result = blockchain.addBlock(wrongIndexBlock);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.isValid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Invalid block index'))).toBe(true);
  });

  it('should handle empty transaction lists correctly', () => {
    const blockchain = new Blockchain();
    const latest = blockchain.getLatestBlock();
    
    // Create block with no transactions
    const emptyBlock = createBlock(
      latest.header.index + 1,
      latest.hash,
      [], // No transactions
      1,
      0,
      latest.header.timestamp + 1000
    );
    
    const result = blockchain.addBlock(emptyBlock);
    expect(result.errors).toHaveLength(0);
    expect(result.isValid).toBe(true);
    expect(blockchain.isValid()).toBe(true);
  });

  it('should maintain chain integrity after loading from external data', () => {
    const blockchain1 = new Blockchain();
    
    // Build chain in first blockchain
    const tx = createTransaction([], [{ address: 'test', amount: 50 }]);
    const latest = blockchain1.getLatestBlock();
    const block = createBlock(latest.header.index + 1, latest.hash, [tx], 1, 0, latest.header.timestamp + 1000);
    blockchain1.addBlock(block);
    
    // Export and load into new blockchain
    const chainData = blockchain1.export();
    const blockchain2 = new Blockchain();
    const errors = blockchain2.replaceChain(chainData);
    
    expect(errors).toHaveLength(0);
    expect(blockchain2.isValid()).toBe(true);
    expect(blockchain2.getLength()).toBe(blockchain1.getLength());
  });
});