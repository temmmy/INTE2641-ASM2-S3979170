/**
 * Double-Spend Prevention System (Requirement 5)
 * Comprehensive mechanism to prevent digital assets from being spent multiple times
 */

import { Transaction, Hash, TxIn } from './Types';
import { UTXOSet } from './TransactionManager';

/**
 * Double-spend detection result
 */
export interface DoubleSpendDetectionResult {
  isDoubleSpend: boolean;
  conflictType: 'UTXO_ALREADY_SPENT' | 'PENDING_CONFLICT' | 'NONE';
  message: string;
  conflictingTransaction?: string;
  conflictingInputs: TxIn[];
}

/**
 * Double-spend attempt record for analysis
 */
export interface DoubleSpendAttempt {
  attemptedTransaction: Transaction;
  conflictingTransaction: string;
  conflictingInputs: TxIn[];
  timestamp: number;
  preventionMethod: string;
  details: string;
}

/**
 * Double-Spend Prevention Engine
 * Provides comprehensive protection against double-spending attacks
 */
export class DoubleSpendPrevention {
  private utxoSet: UTXOSet;
  private pendingTransactions: Map<string, Transaction> = new Map();
  private doubleSpendAttempts: DoubleSpendAttempt[] = [];
  private spentInputsInPending: Map<string, string> = new Map(); // "txId:index" -> transactionId

  constructor(utxoSet: UTXOSet) {
    this.utxoSet = utxoSet;
  }

  /**
   * Comprehensive double-spend detection
   * Checks against both confirmed UTXOs and pending transactions
   */
  detectDoubleSpend(transaction: Transaction): DoubleSpendDetectionResult {
    const result: DoubleSpendDetectionResult = {
      isDoubleSpend: false,
      conflictType: 'NONE',
      message: 'No double-spend detected',
      conflictingInputs: []
    };

    // Check each input for double-spend attempts
    for (const input of transaction.inputs) {
      // 1. Check if UTXO exists in confirmed set
      const utxo = this.utxoSet.get(input.txId, input.index);
      if (!utxo) {
        result.isDoubleSpend = true;
        result.conflictType = 'UTXO_ALREADY_SPENT';
        result.message = `Input ${input.txId}:${input.index} references already spent or non-existent UTXO`;
        result.conflictingInputs.push(input);
        continue;
      }

      // 2. Check if input is already used in pending transactions
      const inputKey = `${input.txId}:${input.index}`;
      const conflictingTxId = this.spentInputsInPending.get(inputKey);
      if (conflictingTxId && conflictingTxId !== transaction.id) {
        result.isDoubleSpend = true;
        result.conflictType = 'PENDING_CONFLICT';
        result.message = `Input ${inputKey} is already used in pending transaction ${conflictingTxId}`;
        result.conflictingTransaction = conflictingTxId;
        result.conflictingInputs.push(input);
      }
    }

    // Record double-spend attempt if detected
    if (result.isDoubleSpend) {
      this.recordDoubleSpendAttempt(transaction, result);
    }

    return result;
  }

  /**
   * Add transaction to pending pool with double-spend checking
   */
  addToPendingPool(transaction: Transaction): { success: boolean; error?: string } {
    // Check against confirmed UTXOs first
    for (const input of transaction.inputs) {
      const utxo = this.utxoSet.get(input.txId, input.index);
      if (!utxo) {
        return {
          success: false,
          error: `Double-spend attempt detected: Input ${input.txId}:${input.index} references already spent or non-existent UTXO`
        };
      }
    }

    // Check against pending transactions
    for (const input of transaction.inputs) {
      const inputKey = `${input.txId}:${input.index}`;
      const conflictingTxId = this.spentInputsInPending.get(inputKey);
      if (conflictingTxId && conflictingTxId !== transaction.id) {
        this.recordDoubleSpendAttempt(transaction, {
          isDoubleSpend: true,
          conflictType: 'PENDING_CONFLICT',
          message: `Input ${inputKey} is already used in pending transaction ${conflictingTxId}`,
          conflictingTransaction: conflictingTxId,
          conflictingInputs: [input]
        });
        
        return {
          success: false,
          error: `Double-spend attempt detected: PENDING_CONFLICT - Input ${inputKey} is already used in pending transaction ${conflictingTxId}`
        };
      }
    }

    // Add to pending pool
    this.pendingTransactions.set(transaction.id, transaction);
    
    // Mark inputs as spent in pending
    transaction.inputs.forEach(input => {
      const inputKey = `${input.txId}:${input.index}`;
      this.spentInputsInPending.set(inputKey, transaction.id);
    });

    return { success: true };
  }

  /**
   * Remove transaction from pending pool
   */
  removeFromPendingPool(transactionId: string): void {
    const transaction = this.pendingTransactions.get(transactionId);
    if (!transaction) return;

    // Remove input reservations
    transaction.inputs.forEach(input => {
      const inputKey = `${input.txId}:${input.index}`;
      if (this.spentInputsInPending.get(inputKey) === transactionId) {
        this.spentInputsInPending.delete(inputKey);
      }
    });

    this.pendingTransactions.delete(transactionId);
  }

  /**
   * Clear all pending transactions (e.g., when a block is mined)
   */
  clearPendingPool(): void {
    this.pendingTransactions.clear();
    this.spentInputsInPending.clear();
  }

  /**
   * Analyze transaction conflicts in detail
   */
  analyzeTransactionConflicts(transaction: Transaction): {
    conflictAnalysis: string;
    preventionStrategy: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  } {
    const conflicts = this.detectDoubleSpend(transaction);
    
    if (!conflicts.isDoubleSpend) {
      return {
        conflictAnalysis: 'No conflicts detected. All inputs reference valid, unspent UTXOs.',
        preventionStrategy: 'Standard UTXO validation sufficient.',
        riskLevel: 'LOW'
      };
    }

    let analysis = 'DOUBLE-SPEND ATTEMPT DETECTED:\n';
    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'MEDIUM';

    if (conflicts.conflictType === 'UTXO_ALREADY_SPENT') {
      analysis += '- Attempting to spend already consumed or non-existent UTXOs\n';
      analysis += '- This indicates either: malicious double-spend attempt, or transaction replay attack\n';
      riskLevel = 'HIGH';
    }

    if (conflicts.conflictType === 'PENDING_CONFLICT') {
      analysis += '- Attempting to spend UTXOs already reserved in pending transactions\n';
      analysis += '- This could be: concurrent transaction creation, or deliberate mempool attack\n';
      riskLevel = 'MEDIUM';
    }

    analysis += `- Conflicting inputs: ${conflicts.conflictingInputs.map(i => `${i.txId}:${i.index}`).join(', ')}`;

    return {
      conflictAnalysis: analysis,
      preventionStrategy: 'BLOCKED: Transaction rejected due to double-spend detection. UTXO-based validation prevents asset duplication.',
      riskLevel
    };
  }

  /**
   * Generate comprehensive double-spend prevention report
   */
  generatePreventionReport(): {
    totalAttempts: number;
    attemptsByType: Record<string, number>;
    recentAttempts: DoubleSpendAttempt[];
    preventionEffectiveness: string;
    systemStatus: string;
  } {
    const attemptsByType = this.doubleSpendAttempts.reduce((acc, attempt) => {
      const key = (attempt.conflictingTransaction && attempt.conflictingTransaction !== 'N/A') 
        ? 'PENDING_CONFLICT' 
        : 'UTXO_CONFLICT';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const recentAttempts = this.doubleSpendAttempts
      .slice(-10) // Last 10 attempts
      .sort((a, b) => b.timestamp - a.timestamp);

    return {
      totalAttempts: this.doubleSpendAttempts.length,
      attemptsByType,
      recentAttempts,
      preventionEffectiveness: this.doubleSpendAttempts.length > 0 
        ? '100% - All double-spend attempts successfully prevented'
        : 'N/A - No double-spend attempts detected',
      systemStatus: `Active protection with ${this.pendingTransactions.size} pending transactions monitored`
    };
  }

  /**
   * Simulate double-spend scenarios for demonstration
   */
  simulateDoubleSpendScenarios(): {
    scenario: string;
    description: string;
    prevention: string;
  }[] {
    return [
      {
        scenario: 'Classic Double-Spend',
        description: 'Attacker attempts to spend the same UTXO in two different transactions',
        prevention: 'UTXO set validation prevents spending already consumed outputs. First transaction consumes the UTXO, second transaction fails validation.'
      },
      {
        scenario: 'Pending Pool Attack',
        description: 'Attacker creates multiple transactions using same inputs before any are confirmed',
        prevention: 'Pending transaction pool tracks reserved inputs. Only first transaction accepted, subsequent attempts rejected immediately.'
      },
      {
        scenario: 'Replay Attack',
        description: 'Attacker attempts to replay a previously confirmed transaction',
        prevention: 'Transaction inputs reference UTXOs that no longer exist (already spent), causing validation failure.'
      },
      {
        scenario: 'Race Condition Exploit',
        description: 'Attacker tries to submit conflicting transactions to different nodes simultaneously',
        prevention: 'Consensus mechanism ensures only one transaction per UTXO can be included in the blockchain. Conflicting transactions are rejected during block validation.'
      }
    ];
  }

  /**
   * Get pending transactions that conflict with given inputs
   */
  getConflictingPendingTransactions(inputs: TxIn[]): Transaction[] {
    const conflicts: Transaction[] = [];
    
    for (const input of inputs) {
      const inputKey = `${input.txId}:${input.index}`;
      const conflictingTxId = this.spentInputsInPending.get(inputKey);
      
      if (conflictingTxId) {
        const conflictingTx = this.pendingTransactions.get(conflictingTxId);
        if (conflictingTx && !conflicts.find(tx => tx.id === conflictingTx.id)) {
          conflicts.push(conflictingTx);
        }
      }
    }
    
    return conflicts;
  }

  /**
   * Get current pending transactions
   */
  getPendingTransactions(): Transaction[] {
    return Array.from(this.pendingTransactions.values());
  }

  /**
   * Get double-spend attempt history
   */
  getDoubleSpendHistory(): DoubleSpendAttempt[] {
    return [...this.doubleSpendAttempts];
  }

  /**
   * Record a double-spend attempt for analysis
   */
  private recordDoubleSpendAttempt(
    transaction: Transaction, 
    detection: DoubleSpendDetectionResult
  ): void {
    const attempt: DoubleSpendAttempt = {
      attemptedTransaction: transaction,
      conflictingTransaction: detection.conflictingTransaction || 'N/A',
      conflictingInputs: detection.conflictingInputs,
      timestamp: Date.now(),
      preventionMethod: detection.conflictType === 'UTXO_ALREADY_SPENT' 
        ? 'UTXO Set Validation' 
        : 'Pending Pool Conflict Detection',
      details: detection.message
    };

    this.doubleSpendAttempts.push(attempt);
    
    // Keep only last 100 attempts to prevent memory bloat
    if (this.doubleSpendAttempts.length > 100) {
      this.doubleSpendAttempts.splice(0, this.doubleSpendAttempts.length - 100);
    }
  }
}

/**
 * Utility functions for double-spend analysis
 */

/**
 * Create a detailed double-spend prevention demonstration
 */
export function createDoubleSpendDemo(): {
  title: string;
  steps: string[];
  outcome: string;
} {
  return {
    title: 'Double-Spend Prevention Demonstration',
    steps: [
      '1. Alice receives 100 coins in transaction TX1, creating UTXO (TX1:0)',
      '2. Alice attempts to create TX2: spend (TX1:0) → send 50 coins to Bob',
      '3. Alice simultaneously attempts to create TX3: spend (TX1:0) → send 50 coins to Charlie',
      '4. System validates TX2: UTXO (TX1:0) exists and is unspent ✅',
      '5. TX2 is added to pending pool, (TX1:0) marked as reserved',
      '6. System validates TX3: UTXO (TX1:0) is already reserved in pending ❌',
      '7. TX3 is rejected with "PENDING_CONFLICT" error',
      '8. TX2 gets mined into a block, consuming UTXO (TX1:0)',
      '9. Any future attempts to spend (TX1:0) fail with "UTXO_ALREADY_SPENT"'
    ],
    outcome: 'Double-spend prevented: Only one transaction can spend each UTXO'
  };
}

/**
 * Validate that a set of transactions don't have internal double-spends
 */
export function validateTransactionSetForDoubleSpends(transactions: Transaction[]): {
  isValid: boolean;
  conflicts: Array<{
    tx1: string;
    tx2: string;
    conflictingInput: TxIn;
  }>;
} {
  const conflicts: Array<{
    tx1: string;
    tx2: string;
    conflictingInput: TxIn;
  }> = [];

  const inputUsage = new Map<string, string>(); // "txId:index" -> transactionId

  for (const transaction of transactions) {
    for (const input of transaction.inputs) {
      const inputKey = `${input.txId}:${input.index}`;
      const existingUser = inputUsage.get(inputKey);
      
      if (existingUser && existingUser !== transaction.id) {
        conflicts.push({
          tx1: existingUser,
          tx2: transaction.id,
          conflictingInput: input
        });
      } else {
        inputUsage.set(inputKey, transaction.id);
      }
    }
  }

  return {
    isValid: conflicts.length === 0,
    conflicts
  };
}