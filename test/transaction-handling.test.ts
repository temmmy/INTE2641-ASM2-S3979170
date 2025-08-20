/**
 * Tests for Transaction Handling & Merkle Trees (Requirement 3)
 * Verifies UTXO model, transaction validation, and Merkle tree functionality
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { TransactionManager, UTXOSet } from '../src/domain/TransactionManager';
import { createTransaction, createCoinbaseTransaction, createBlock } from '../src/domain/Block';
import { MerkleTree, computeMerkleRoot, generateMerkleProof, verifyMerkleProof } from '../src/domain/Merkle';
import { Transaction } from '../src/domain/Types';

describe('Transaction Handling Tests', () => {
  let txManager: TransactionManager;
  
  beforeEach(() => {
    txManager = new TransactionManager();
  });

  describe('UTXO Set Management', () => {
    it('should initialize with empty UTXO set', () => {
      const utxoSet = txManager.getUTXOSet();
      expect(utxoSet.size()).toBe(0);
      expect(utxoSet.getBalance('alice')).toBe(0);
    });

    it('should handle coinbase transactions correctly', () => {
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const block = createBlock(0, '0', [coinbase], 1);
      
      const errors = txManager.processBlock(block);
      expect(errors).toHaveLength(0);
      
      // Alice should have 1000 coins
      expect(txManager.getBalance('alice')).toBe(1000);
      expect(txManager.getUTXOSet().size()).toBe(1);
    });

    it('should process regular transactions with UTXO consumption', () => {
      // Setup: Create initial UTXOs via coinbase
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Create a transaction from Alice to Bob
      const result = txManager.createTransaction('alice', 'bob', 300);
      expect(result.transaction).toBeDefined();
      expect(result.error).toBeUndefined();
      
      const tx = result.transaction!;
      expect(tx.inputs).toHaveLength(1);
      expect(tx.outputs).toHaveLength(2); // Payment + change
      expect(tx.outputs[0].amount).toBe(300);
      expect(tx.outputs[1].amount).toBe(700); // Change
      
      // Process the transaction
      const block2 = createBlock(1, 'prev', [tx], 1);
      const errors = txManager.processBlock(block2);
      expect(errors).toHaveLength(0);
      
      // Check balances
      expect(txManager.getBalance('alice')).toBe(700);
      expect(txManager.getBalance('bob')).toBe(300);
      expect(txManager.getUTXOSet().size()).toBe(2); // Change + payment UTXOs
    });

    it('should reject transactions with insufficient funds', () => {
      const coinbase = createCoinbaseTransaction('alice', 100);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Try to spend more than available
      const result = txManager.createTransaction('alice', 'bob', 200);
      expect(result.transaction).toBeNull();
      expect(result.error).toContain('Insufficient funds');
    });

    it('should prevent double spending', () => {
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Create first transaction
      const tx1 = txManager.createTransaction('alice', 'bob', 500).transaction!;
      const block1 = createBlock(1, 'prev', [tx1], 1);
      txManager.processBlock(block1);
      
      // Try to create second transaction using same inputs (double spend attempt)
      const tx2 = createTransaction(
        [{ txId: coinbase.id, index: 0 }], // Same input as tx1
        [{ address: 'charlie', amount: 400 }]
      );
      
      const errors = txManager.validateTransaction(tx2);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].type).toBe('INVALID_INPUT');
    });

    it('should validate transaction structure', () => {
      // Test invalid transaction with negative amount
      const invalidTx = createTransaction(
        [],
        [{ address: 'alice', amount: -100 }]
      );
      
      const errors = txManager.validateTransaction(invalidTx);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some(e => e.message.includes('positive number'))).toBe(true);
    });
  });

  describe('Complex Transaction Scenarios', () => {
    it('should handle multiple inputs and outputs', () => {
      // Setup multiple UTXOs for Alice
      const coinbase1 = createCoinbaseTransaction('alice', 300);
      const coinbase2 = createCoinbaseTransaction('alice', 200);
      const genesisBlock = createBlock(0, '0', [coinbase1, coinbase2], 1);
      txManager.processBlock(genesisBlock);
      
      expect(txManager.getBalance('alice')).toBe(500);
      expect(txManager.getUTXOSet().size()).toBe(2);
      
      // Create transaction that uses both UTXOs
      const result = txManager.createTransaction('alice', 'bob', 450);
      expect(result.transaction).toBeDefined();
      
      const tx = result.transaction!;
      expect(tx.inputs).toHaveLength(2); // Uses both UTXOs
      expect(tx.outputs[0].amount).toBe(450); // Payment to Bob
      expect(tx.outputs[1].amount).toBe(50);  // Change to Alice
      
      // Process and verify
      const block2 = createBlock(1, 'prev', [tx], 1);
      const errors = txManager.processBlock(block2);
      expect(errors).toHaveLength(0);
      
      expect(txManager.getBalance('alice')).toBe(50);
      expect(txManager.getBalance('bob')).toBe(450);
    });

    it('should handle transaction chains', () => {
      // Alice gets coins
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const block0 = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(block0);
      
      // Alice -> Bob
      const tx1 = txManager.createTransaction('alice', 'bob', 400).transaction!;
      const block1 = createBlock(1, 'prev1', [tx1], 1);
      txManager.processBlock(block1);
      
      // Bob -> Charlie
      const tx2 = txManager.createTransaction('bob', 'charlie', 200).transaction!;
      const block2 = createBlock(2, 'prev2', [tx2], 1);
      txManager.processBlock(block2);
      
      // Verify final balances
      expect(txManager.getBalance('alice')).toBe(600);  // 1000 - 400
      expect(txManager.getBalance('bob')).toBe(200);    // 400 - 200
      expect(txManager.getBalance('charlie')).toBe(200); // 200
    });
  });
});

describe('Merkle Tree Tests', () => {
  it('should compute correct Merkle root for single transaction', () => {
    const tx = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tree = new MerkleTree([tx]);
    
    expect(tree.getRoot()).toBe(tx.id);
    expect(tree.includes(tx.id)).toBe(true);
    expect(tree.getStats().transactionCount).toBe(1);
  });

  it('should compute correct Merkle root for multiple transactions', () => {
    const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
    const tx3 = createTransaction([], [{ address: 'charlie', amount: 300 }]);
    
    const transactions = [tx1, tx2, tx3];
    const tree = new MerkleTree(transactions);
    
    // Verify all transactions are included
    expect(tree.includes(tx1.id)).toBe(true);
    expect(tree.includes(tx2.id)).toBe(true);
    expect(tree.includes(tx3.id)).toBe(true);
    
    // Verify root computation matches manual calculation
    const expectedRoot = computeMerkleRoot([tx1.id, tx2.id, tx3.id]);
    expect(tree.getRoot()).toBe(expectedRoot);
    
    expect(tree.getStats().transactionCount).toBe(3);
  });

  it('should generate and verify Merkle proofs', () => {
    const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
    const tx3 = createTransaction([], [{ address: 'charlie', amount: 300 }]);
    const tx4 = createTransaction([], [{ address: 'dave', amount: 400 }]);
    
    const transactions = [tx1, tx2, tx3, tx4];
    const tree = new MerkleTree(transactions);
    
    // Generate proof for tx2
    const proof = tree.generateProof(tx2.id);
    expect(proof).toBeDefined();
    expect(proof!.transactionId).toBe(tx2.id);
    expect(proof!.merkleRoot).toBe(tree.getRoot());
    
    // Verify the proof
    expect(tree.verifyProof(proof!)).toBe(true);
    expect(verifyMerkleProof(proof!)).toBe(true);
    
    // Test proof for non-existent transaction
    const invalidProof = tree.generateProof('non-existent-tx');
    expect(invalidProof).toBeNull();
  });

  it('should handle empty transaction list', () => {
    const tree = new MerkleTree([]);
    expect(tree.getStats().transactionCount).toBe(0);
    expect(tree.getRoot()).toBeDefined();
    expect(tree.isValid()).toBe(true);
  });

  it('should detect Merkle root tampering', () => {
    const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
    
    const tree = new MerkleTree([tx1, tx2]);
    const validProof = tree.generateProof(tx1.id)!;
    
    // Tamper with the Merkle root in the proof
    const tamperedProof = {
      ...validProof,
      merkleRoot: 'fake_root'
    };
    
    expect(verifyMerkleProof(tamperedProof)).toBe(false);
    expect(tree.verifyProof(tamperedProof)).toBe(false);
  });

  it('should maintain integrity with large transaction sets', () => {
    // Create 100 transactions
    const transactions: Transaction[] = [];
    for (let i = 0; i < 100; i++) {
      const tx = createTransaction([], [{ address: `user${i}`, amount: i + 1 }]);
      transactions.push(tx);
    }
    
    const tree = new MerkleTree(transactions);
    expect(tree.getStats().transactionCount).toBe(100);
    expect(tree.isValid()).toBe(true);
    
    // Verify random transactions are included
    const randomTx = transactions[42];
    expect(tree.includes(randomTx.id)).toBe(true);
    
    const proof = tree.generateProof(randomTx.id);
    expect(proof).toBeDefined();
    expect(tree.verifyProof(proof!)).toBe(true);
  });

  it('should integrate properly with blocks', () => {
    const tx1 = createTransaction([], [{ address: 'alice', amount: 100 }]);
    const tx2 = createTransaction([], [{ address: 'bob', amount: 200 }]);
    
    const block = createBlock(1, 'prev', [tx1, tx2], 1);
    const tree = new MerkleTree([tx1, tx2]);
    
    // Block's Merkle root should match tree's root
    expect(block.header.merkleRoot).toBe(tree.getRoot());
    
    // Should be able to prove any transaction was in the block
    const proof1 = tree.generateProof(tx1.id);
    const proof2 = tree.generateProof(tx2.id);
    
    expect(proof1).toBeDefined();
    expect(proof2).toBeDefined();
    expect(proof1!.merkleRoot).toBe(block.header.merkleRoot);
    expect(proof2!.merkleRoot).toBe(block.header.merkleRoot);
  });
});