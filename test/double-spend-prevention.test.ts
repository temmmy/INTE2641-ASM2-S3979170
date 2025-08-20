/**
 * Tests for Double-Spend Prevention (Requirement 5)
 * Comprehensive testing of mechanisms to prevent digital assets from being spent multiple times
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { TransactionManager } from '../src/domain/TransactionManager';
import { DoubleSpendPrevention, createDoubleSpendDemo, validateTransactionSetForDoubleSpends } from '../src/domain/DoubleSpendPrevention';
import { createTransaction, createCoinbaseTransaction, createBlock } from '../src/domain/Block';
import { Transaction } from '../src/domain/Types';

describe('Double-Spend Prevention Tests', () => {
  let txManager: TransactionManager;
  
  beforeEach(() => {
    txManager = new TransactionManager();
  });

  describe('Basic Double-Spend Detection', () => {
    it('should detect classic double-spend attempt', () => {
      // Setup: Alice gets 1000 coins
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Alice creates legitimate transaction: spend 500 to Bob
      const tx1Result = txManager.createTransaction('alice', 'bob', 500);
      expect(tx1Result.transaction).toBeDefined();
      const tx1 = tx1Result.transaction!;
      
      // Process first transaction
      const block1 = createBlock(1, 'prev', [tx1], 1);
      txManager.processBlock(block1);
      
      // Attempt double-spend: Alice tries to spend the same UTXO again
      const doubleSpendTx = createTransaction(
        [{ txId: coinbase.id, index: 0 }], // Same input as tx1
        [{ address: 'charlie', amount: 400 }]
      );
      
      const doubleSpendResult = txManager.detectDoubleSpend(doubleSpendTx);
      
      expect(doubleSpendResult.isDoubleSpend).toBe(true);
      expect(doubleSpendResult.conflictType).toBe('UTXO_ALREADY_SPENT');
      expect(doubleSpendResult.message).toContain('already spent or non-existent UTXO');
      expect(doubleSpendResult.conflictingInputs).toHaveLength(1);
      expect(doubleSpendResult.conflictingInputs[0].txId).toBe(coinbase.id);
    });

    it('should prevent double-spend in pending pool', () => {
      // Setup: Alice gets 1000 coins
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Alice creates first transaction to Bob
      const tx1Result = txManager.createTransaction('alice', 'bob', 600);
      const tx1 = tx1Result.transaction!;
      
      // Add to pending pool
      const pendingResult1 = txManager.addTransactionToPendingPool(tx1);
      expect(pendingResult1.success).toBe(true);
      
      // Alice attempts to create conflicting transaction to Charlie using same input
      const tx2 = createTransaction(
        [{ txId: coinbase.id, index: 0 }], // Same input as tx1
        [{ address: 'charlie', amount: 400 }]
      );
      
      // Attempt to add conflicting transaction to pending pool
      const pendingResult2 = txManager.addTransactionToPendingPool(tx2);
      expect(pendingResult2.success).toBe(false);
      expect(pendingResult2.error).toContain('Double-spend attempt detected');
      expect(pendingResult2.error).toContain('PENDING_CONFLICT');
      
      // Verify only one transaction in pending pool
      expect(txManager.getPendingTransactions()).toHaveLength(1);
      expect(txManager.getPendingTransactions()[0].id).toBe(tx1.id);
    });

    it('should allow valid sequential transactions', () => {
      // Setup: Alice gets 1000 coins
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Alice sends 400 to Bob (creates change output)
      const tx1Result = txManager.createTransaction('alice', 'bob', 400);
      const tx1 = tx1Result.transaction!;
      const block1 = createBlock(1, 'prev1', [tx1], 1);
      txManager.processBlock(block1);
      
      // Alice should now have 600 coins in change
      expect(txManager.getBalance('alice')).toBe(600);
      expect(txManager.getBalance('bob')).toBe(400);
      
      // Alice can legitimately spend her remaining balance
      const tx2Result = txManager.createTransaction('alice', 'charlie', 300);
      expect(tx2Result.transaction).toBeDefined();
      const tx2 = tx2Result.transaction!;
      
      // This should not be a double-spend (using different UTXO)
      const doubleSpendCheck = txManager.detectDoubleSpend(tx2);
      expect(doubleSpendCheck.isDoubleSpend).toBe(false);
      expect(doubleSpendCheck.conflictType).toBe('NONE');
    });
  });

  describe('Pending Pool Management', () => {
    it('should track pending transactions correctly', () => {
      // Setup: Create separate UTXOs for Alice
      const coinbase1 = createCoinbaseTransaction('alice', 500);
      const coinbase2 = createCoinbaseTransaction('alice', 400);
      const genesisBlock = createBlock(0, '0', [coinbase1, coinbase2], 1);
      txManager.processBlock(genesisBlock);
      
      // Create non-conflicting transactions using different UTXOs
      const tx1 = createTransaction(
        [{ txId: coinbase1.id, index: 0 }],
        [{ address: 'bob', amount: 200 }, { address: 'alice', amount: 300 }]
      );
      
      const tx2 = createTransaction(
        [{ txId: coinbase2.id, index: 0 }],
        [{ address: 'charlie', amount: 300 }, { address: 'alice', amount: 100 }]
      );
      
      // Add to pending pool
      expect(txManager.addTransactionToPendingPool(tx1).success).toBe(true);
      expect(txManager.addTransactionToPendingPool(tx2).success).toBe(true);
      
      // Verify both are in pending pool
      const pending = txManager.getPendingTransactions();
      expect(pending).toHaveLength(2);
      expect(pending.map(tx => tx.id)).toContain(tx1.id);
      expect(pending.map(tx => tx.id)).toContain(tx2.id);
    });

    it('should remove transactions from pending pool', () => {
      // Setup
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      const txResult = txManager.createTransaction('alice', 'bob', 500);
      const tx = txResult.transaction!;
      
      // Add and then remove
      expect(txManager.addTransactionToPendingPool(tx).success).toBe(true);
      expect(txManager.getPendingTransactions()).toHaveLength(1);
      
      txManager.removeTransactionFromPendingPool(tx.id);
      expect(txManager.getPendingTransactions()).toHaveLength(0);
      
      // Now the same transaction can be added again
      expect(txManager.addTransactionToPendingPool(tx).success).toBe(true);
    });

    it('should clear entire pending pool', () => {
      // Setup with multiple transactions using separate UTXOs
      const coinbase1 = createCoinbaseTransaction('alice', 500);
      const coinbase2 = createCoinbaseTransaction('alice', 400);
      const genesisBlock = createBlock(0, '0', [coinbase1, coinbase2], 1);
      txManager.processBlock(genesisBlock);
      
      const tx1 = createTransaction(
        [{ txId: coinbase1.id, index: 0 }],
        [{ address: 'bob', amount: 200 }, { address: 'alice', amount: 300 }]
      );
      
      const tx2 = createTransaction(
        [{ txId: coinbase2.id, index: 0 }],
        [{ address: 'charlie', amount: 300 }, { address: 'alice', amount: 100 }]
      );
      
      txManager.addTransactionToPendingPool(tx1);
      txManager.addTransactionToPendingPool(tx2);
      expect(txManager.getPendingTransactions()).toHaveLength(2);
      
      txManager.clearPendingPool();
      expect(txManager.getPendingTransactions()).toHaveLength(0);
    });
  });

  describe('Conflict Analysis', () => {
    it('should provide detailed conflict analysis', () => {
      // Setup double-spend scenario
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // First transaction (legitimate)
      const tx1 = txManager.createTransaction('alice', 'bob', 500).transaction!;
      txManager.addTransactionToPendingPool(tx1);
      
      // Second transaction (double-spend attempt)
      const tx2 = createTransaction(
        [{ txId: coinbase.id, index: 0 }],
        [{ address: 'charlie', amount: 400 }]
      );
      
      const analysis = txManager.analyzeTransactionConflicts(tx2);
      
      expect(analysis.riskLevel).toBe('MEDIUM'); // PENDING_CONFLICT
      expect(analysis.conflictAnalysis).toContain('DOUBLE-SPEND ATTEMPT DETECTED');
      expect(analysis.conflictAnalysis).toContain('pending transactions');
      expect(analysis.preventionStrategy).toContain('BLOCKED');
      expect(analysis.preventionStrategy).toContain('UTXO-based validation');
    });

    it('should analyze low-risk valid transactions', () => {
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      const validTx = txManager.createTransaction('alice', 'bob', 500).transaction!;
      const analysis = txManager.analyzeTransactionConflicts(validTx);
      
      expect(analysis.riskLevel).toBe('LOW');
      expect(analysis.conflictAnalysis).toContain('No conflicts detected');
      expect(analysis.preventionStrategy).toContain('Standard UTXO validation sufficient');
    });
  });

  describe('Double-Spend Reporting', () => {
    it('should track double-spend attempts', () => {
      // Setup
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Create legitimate transaction
      const tx1 = txManager.createTransaction('alice', 'bob', 500).transaction!;
      const block1 = createBlock(1, 'prev', [tx1], 1);
      txManager.processBlock(block1);
      
      // Attempt double-spend (should be detected and recorded)
      const doubleSpendTx = createTransaction(
        [{ txId: coinbase.id, index: 0 }],
        [{ address: 'charlie', amount: 400 }]
      );
      
      txManager.detectDoubleSpend(doubleSpendTx);
      
      // Check reporting
      const report = txManager.generateDoubleSpendReport();
      expect(report.totalAttempts).toBe(1);
      expect(report.preventionEffectiveness).toContain('100%');
      expect(report.attemptsByType['UTXO_CONFLICT']).toBe(1);
      
      const history = txManager.getDoubleSpendHistory();
      expect(history).toHaveLength(1);
      expect(history[0].attemptedTransaction.id).toBe(doubleSpendTx.id);
      expect(history[0].preventionMethod).toContain('UTXO Set Validation');
    });
  });

  describe('Advanced Double-Spend Scenarios', () => {
    it('should handle multiple input double-spend attempts', () => {
      // Setup: Alice gets multiple UTXOs
      const coinbase1 = createCoinbaseTransaction('alice', 500);
      const coinbase2 = createCoinbaseTransaction('alice', 300);
      const genesisBlock = createBlock(0, '0', [coinbase1, coinbase2], 1);
      txManager.processBlock(genesisBlock);
      
      // Alice creates transaction using both UTXOs
      const legitimateTx = createTransaction(
        [
          { txId: coinbase1.id, index: 0 },
          { txId: coinbase2.id, index: 0 }
        ],
        [{ address: 'bob', amount: 750 }]
      );
      
      txManager.addTransactionToPendingPool(legitimateTx);
      
      // Attempt to create transaction using one of the same inputs
      const doubleSpendTx = createTransaction(
        [
          { txId: coinbase1.id, index: 0 }, // Conflicts with legitimateTx
          // Could add other inputs
        ],
        [{ address: 'charlie', amount: 400 }]
      );
      
      const result = txManager.addTransactionToPendingPool(doubleSpendTx);
      expect(result.success).toBe(false);
      expect(result.error).toContain('Double-spend attempt detected');
    });

    it('should validate transaction sets for internal conflicts', () => {
      // Create transactions with internal conflicts
      const tx1 = createTransaction(
        [{ txId: 'shared_tx', index: 0 }],
        [{ address: 'alice', amount: 100 }]
      );
      
      const tx2 = createTransaction(
        [{ txId: 'shared_tx', index: 0 }], // Same input as tx1
        [{ address: 'bob', amount: 100 }]
      );
      
      const validation = validateTransactionSetForDoubleSpends([tx1, tx2]);
      
      expect(validation.isValid).toBe(false);
      expect(validation.conflicts).toHaveLength(1);
      expect(validation.conflicts[0].tx1).toBe(tx1.id);
      expect(validation.conflicts[0].tx2).toBe(tx2.id);
      expect(validation.conflicts[0].conflictingInput.txId).toBe('shared_tx');
    });
  });

  describe('Enhanced Validation', () => {
    it('should provide comprehensive validation with double-spend checking', () => {
      // Setup
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Test valid transaction
      const validTx = txManager.createTransaction('alice', 'bob', 500).transaction!;
      const validResult = txManager.validateTransactionWithDoubleSpendCheck(validTx);
      
      expect(validResult.isValid).toBe(true);
      expect(validResult.structuralErrors).toHaveLength(0);
      expect(validResult.doubleSpendResult.isDoubleSpend).toBe(false);
      
      // Test invalid transaction (double-spend)
      const block1 = createBlock(1, 'prev', [validTx], 1);
      txManager.processBlock(block1);
      
      const doubleSpendTx = createTransaction(
        [{ txId: coinbase.id, index: 0 }],
        [{ address: 'charlie', amount: 400 }]
      );
      
      const invalidResult = txManager.validateTransactionWithDoubleSpendCheck(doubleSpendTx);
      
      expect(invalidResult.isValid).toBe(false);
      expect(invalidResult.doubleSpendResult.isDoubleSpend).toBe(true);
      expect(invalidResult.doubleSpendResult.conflictType).toBe('UTXO_ALREADY_SPENT');
    });
  });

  describe('Double-Spend Prevention Demo', () => {
    it('should provide educational demonstration', () => {
      const demo = createDoubleSpendDemo();
      
      expect(demo.title).toContain('Double-Spend Prevention');
      expect(demo.steps).toHaveLength(9);
      expect(demo.steps[0]).toContain('Alice receives 100 coins');
      expect(demo.steps[6]).toContain('TX3 is rejected');
      expect(demo.outcome).toContain('Double-spend prevented');
    });
  });

  describe('Integration with Existing Systems', () => {
    it('should work with existing transaction validation', () => {
      // Test that existing validation still works alongside double-spend prevention
      const coinbase = createCoinbaseTransaction('alice', 1000);
      const genesisBlock = createBlock(0, '0', [coinbase], 1);
      txManager.processBlock(genesisBlock);
      
      // Test invalid transaction structure (should fail structural validation)
      const invalidTx = createTransaction(
        [{ txId: coinbase.id, index: 0 }],
        [{ address: 'bob', amount: -100 }] // Negative amount
      );
      
      const errors = txManager.validateTransaction(invalidTx);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some(e => e.message.includes('positive number'))).toBe(true);
      
      // Double-spend check should also work
      const doubleSpendResult = txManager.detectDoubleSpend(invalidTx);
      expect(doubleSpendResult.isDoubleSpend).toBe(false); // UTXO exists, just invalid structure
    });
  });
});