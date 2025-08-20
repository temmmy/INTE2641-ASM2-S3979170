/**
 * Tests for Block Structure (Requirement 1)
 * Verifies all required fields and hash computation
 */

import { describe, it, expect } from 'vitest';
import { 
  createGenesisBlock, 
  createBlock, 
  createTransaction, 
  validateBlockStructure,
  recomputeBlockHash 
} from '../src/domain/Block';
import { computeMerkleRootFromTransactions } from '../src/domain/Merkle';

describe('Block Structure Tests', () => {
  it('should create a valid genesis block with all required fields', () => {
    const genesis = createGenesisBlock('alice', 1000);
    
    // Verify all required header fields are present
    expect(genesis.header.index).toBe(0);
    expect(genesis.header.timestamp).toBe(0);
    expect(genesis.header.prevHash).toBe('0'.repeat(64));
    expect(typeof genesis.header.merkleRoot).toBe('string');
    expect(genesis.header.difficulty).toBe(1);
    expect(genesis.header.nonce).toBe(0);
    
    // Verify block structure
    expect(Array.isArray(genesis.transactions)).toBe(true);
    expect(genesis.transactions.length).toBe(1);
    expect(typeof genesis.hash).toBe('string');
    expect(genesis.hash.length).toBe(64); // SHA-256 hex length
  });
  
  it('should create blocks with consistent hash computation', () => {
    const genesis = createGenesisBlock();
    const tx = createTransaction([], [{ address: 'bob', amount: 100 }]);
    const block = createBlock(1, genesis.hash, [tx], 2, 123);
    
    // Hash should be deterministic
    const recomputedHash = recomputeBlockHash(block);
    expect(block.hash).toBe(recomputedHash);
    
    // Different nonce should produce different hash
    const block2 = createBlock(1, genesis.hash, [tx], 2, 456);
    expect(block.hash).not.toBe(block2.hash);
  });
  
  it('should validate block structure correctly', () => {
    const validBlock = createGenesisBlock();
    const errors = validateBlockStructure(validBlock);
    expect(errors).toHaveLength(0);
    
    // Test invalid block
    const invalidBlock = { ...validBlock };
    invalidBlock.header.index = -1;
    const errorsInvalid = validateBlockStructure(invalidBlock);
    expect(errorsInvalid.length).toBeGreaterThan(0);
    expect(errorsInvalid[0]).toContain('Invalid block index');
  });
  
  it('should maintain Merkle root consistency', () => {
    const tx1 = createTransaction([], [{ address: 'alice', amount: 50 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 30 }]);
    const transactions = [tx1, tx2];
    
    const block = createBlock(1, 'prev', transactions, 1);
    const expectedMerkle = computeMerkleRootFromTransactions(transactions);
    
    expect(block.header.merkleRoot).toBe(expectedMerkle);
  });
  
  it('should detect hash tampering', () => {
    const block = createGenesisBlock();
    const originalHash = block.hash;
    
    // Tamper with the block data
    const tamperedBlock = { ...block };
    tamperedBlock.header.nonce = 999;
    // But keep the original hash (simulating tampering)
    tamperedBlock.hash = originalHash;
    
    const errors = validateBlockStructure(tamperedBlock);
    expect(errors.some(err => err.includes('Hash mismatch'))).toBe(true);
  });
});